import React from "react";

import {
  CODES,
  COLOR_PALETTE,
  ROUNDNESS,
  STROKE_WIDTH,
} from "@excalidraw/common";
import {
  bindBindingElementToFixedPoint,
  distanceToElement,
  getBindingGap,
  updateBoundArrow,
  updateElbowArrowPoints,
  updateStickyNoteLayout,
} from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";

import type {
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawStickyNoteElement,
  ExcalidrawTextElement,
  FixedPointBinding,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";
import type { GlobalPoint, LocalPoint } from "@excalidraw/math";

import {
  actionCopyStyles,
  actionPasteStyles,
  copiedStyles,
} from "../actions/actionStyles";
import { Excalidraw } from "../index";
import { API } from "../tests/helpers/api";
import { Keyboard, Pointer, UI } from "../tests/helpers/ui";
import {
  act,
  fireEvent,
  render,
  screen,
  togglePopover,
} from "../tests/test-utils";

const { h } = window;

const mouse = new Pointer("mouse");

describe("actionStyles", () => {
  beforeEach(async () => {
    await render(<Excalidraw handleKeyboardGlobally={true} />);
  });

  afterEach(async () => {
    // https://github.com/floating-ui/floating-ui/issues/1908#issuecomment-1301553793
    // affects node v16+
    await act(async () => {});
  });

  it("should copy & paste styles via keyboard", async () => {
    UI.clickTool("rectangle");
    mouse.down(10, 10);
    mouse.up(20, 20);

    UI.clickTool("rectangle");
    mouse.down(10, 10);
    mouse.up(20, 20);

    // Change some styles of second rectangle
    togglePopover("Stroke");
    UI.clickOnTestId("color-red");
    togglePopover("Background");
    UI.clickOnTestId("color-blue");
    // Fill style
    fireEvent.click(screen.getByTitle("Cross-hatch"));
    // Stroke width
    fireEvent.click(screen.getByTitle("Bold"));
    // Stroke style
    fireEvent.click(screen.getByTitle("Dotted"));
    // Roughness
    fireEvent.click(screen.getByTitle("Cartoonist"));
    // Opacity
    fireEvent.change(screen.getByTestId("opacity"), {
      target: { value: "60" },
    });

    mouse.reset();

    API.setSelectedElements([h.elements[1]] as NonDeletedExcalidrawElement[]);

    Keyboard.withModifierKeys({ ctrl: true, alt: true }, () => {
      Keyboard.codeDown(CODES.C);
    });
    const secondRect = JSON.parse(copiedStyles)[0];
    expect(secondRect.id).toBe(h.elements[1].id);

    mouse.reset();
    // Paste styles to first rectangle
    API.setSelectedElements([h.elements[0]] as NonDeletedExcalidrawElement[]);
    Keyboard.withModifierKeys({ ctrl: true, alt: true }, () => {
      Keyboard.codeDown(CODES.V);
    });

    const firstRect = API.getSelectedElement();
    expect(firstRect.id).toBe(h.elements[0].id);
    expect(firstRect.strokeColor).toBe("#e03131");
    expect(firstRect.backgroundColor).toBe("#a5d8ff");
    expect(firstRect.fillStyle).toBe("cross-hatch");
    expect(firstRect.strokeWidth).toBe(STROKE_WIDTH.bold);
    expect(firstRect.strokeStyle).toBe("dotted");
    expect(firstRect.roughness).toBe(2); // Cartoonist: 2
    expect(firstRect.opacity).toBe(60);
  });

  it("should show and apply roughness for sticky notes", async () => {
    const stickyNote = API.createElement({
      type: "stickynote",
      roughness: 0,
    });

    API.setElements([stickyNote]);
    API.setSelectedElements([stickyNote]);

    fireEvent.click(screen.getByTitle("Cartoonist"));

    expect(API.getSelectedElement().roughness).toBe(2);
  });

  it("should show and apply roundness for sticky notes", async () => {
    const stickyNote = API.createElement({
      type: "stickynote",
      roundness: null,
    });

    API.setElements([stickyNote]);
    API.setSelectedElements([stickyNote]);

    fireEvent.click(screen.getByTitle("Round"));

    expect(API.getSelectedElement().roundness).toEqual({
      type: ROUNDNESS.PROPORTIONAL_RADIUS,
    });
  });

  it("should hide transparent stroke color for sticky notes", async () => {
    UI.clickTool("stickynote");

    togglePopover("Text color");

    // hidden via `excludedColors` (same mechanism as bucket fill): the swatch
    // is gone, but an invisible placeholder keeps the grid so the remaining
    // colors stay on their usual positions and hotkeys
    expect(screen.queryByTestId("color-transparent")).toBeNull();
    expect(
      document.querySelector(
        '.color-picker-content--default [aria-hidden="true"]',
      ),
    ).not.toBeNull();
    expect(screen.queryByTestId("color-black")).not.toBeNull();
  });

  it("keeps the transparent hotkey dead and the others intact for sticky notes", async () => {
    UI.clickTool("stickynote");

    togglePopover("Text color");

    const picker = document.querySelector(".color-picker-content")!;
    const before = h.state.currentItemStickynoteStrokeColor;

    // `q` maps to the hidden transparent swatch (and to the global tool-lock
    // shortcut) — inside the popup it must be inert, not leaked
    fireEvent.keyDown(picker, { key: "q" });
    expect(h.state.currentItemStickynoteStrokeColor).toBe(before);
    expect(h.state.activeTool.locked).toBe(false);

    // the remaining colors keep their usual keys (w = white)
    fireEvent.keyDown(picker, { key: "w" });
    expect(h.state.currentItemStickynoteStrokeColor).toBe(COLOR_PALETTE.white);
  });

  it("should track sticky note stroke color separately", async () => {
    API.setAppState({
      currentItemStrokeColor: COLOR_PALETTE.red[4],
      currentItemStickynoteStrokeColor: COLOR_PALETTE.black,
    });
    const stickyNote = API.createElement({
      type: "stickynote",
      strokeColor: COLOR_PALETTE.black,
    });

    API.setElements([stickyNote]);
    API.setSelectedElements([stickyNote]);

    togglePopover("Text color");
    UI.clickOnTestId("color-blue");

    expect(API.getSelectedElement().strokeColor).toBe(COLOR_PALETTE.blue[4]);
    expect(h.state.currentItemStickynoteStrokeColor).toBe(
      COLOR_PALETTE.blue[4],
    );
    expect(h.state.currentItemStrokeColor).toBe(COLOR_PALETTE.red[4]);
  });

  const getArrowEndGlobal = (
    arrow: ExcalidrawArrowElement,
    end: "start" | "end",
  ): GlobalPoint => {
    const pt =
      end === "start" ? arrow.points[0] : arrow.points[arrow.points.length - 1];
    return pointFrom<GlobalPoint>(arrow.x + pt[0], arrow.y + pt[1]);
  };

  it("actionPasteStyles preserves grown non-sticky container dimensions and re-routes bound simple & elbow arrows", () => {
    const sourceRect = API.createElement({
      type: "rectangle",
      id: "src-rect",
      x: 500,
      y: 0,
      width: 200,
      height: 100,
      backgroundColor: "#a5d8ff",
      strokeColor: "#e03131",
      boundElements: [{ id: "src-rect-text", type: "text" }],
    });
    const sourceText = API.createElement({
      type: "text",
      id: "src-rect-text",
      containerId: "src-rect",
      x: 520,
      y: 25,
      text: "XL",
      fontSize: 36,
    });

    const targetRect = API.createElement({
      type: "rectangle",
      id: "tgt-rect",
      x: 0,
      y: 0,
      width: 80,
      height: 40,
      boundElements: [
        { id: "tgt-rect-text", type: "text" },
        { id: "tgt-simple-arrow", type: "arrow" },
        { id: "tgt-elbow-arrow", type: "arrow" },
      ],
    });
    const targetText = API.createElement({
      type: "text",
      id: "tgt-rect-text",
      containerId: "tgt-rect",
      x: 10,
      y: 10,
      text: "One Two Three Four",
      fontSize: 12,
    });
    const simpleArrow = API.createElement({
      type: "arrow",
      id: "tgt-simple-arrow",
      x: 40,
      y: 46,
      width: 0,
      height: 150,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 150)],
      startBinding: {
        elementId: "tgt-rect",
        fixedPoint: [0.5, 1],
        mode: "orbit",
      } as FixedPointBinding,
      endBinding: null,
    });
    const elbowArrow = API.createElement({
      type: "arrow",
      id: "tgt-elbow-arrow",
      elbowed: true,
      x: 86,
      y: 20,
      width: 150,
      height: 80,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(150, 80)],
      startBinding: {
        elementId: "tgt-rect",
        fixedPoint: [1, 0.5],
        mode: "orbit",
      } as FixedPointBinding,
      endBinding: null,
    });

    API.setElements([
      sourceRect,
      sourceText,
      targetRect,
      targetText,
      simpleArrow,
      elbowArrow,
    ]);
    act(() => {
      const liveElbow = h.app.scene.getNonDeletedElement(
        "tgt-elbow-arrow",
      ) as ExcalidrawElbowArrowElement;
      h.app.scene.mutateElement(
        liveElbow,
        updateElbowArrowPoints(
          liveElbow,
          h.app.scene.getNonDeletedElementsMap(),
          {
            points: liveElbow.points,
          },
        ),
      );
    });

    API.setSelectedElements([h.app.scene.getNonDeletedElement("src-rect")!]);
    API.executeAction(actionCopyStyles);

    API.setSelectedElements([h.app.scene.getNonDeletedElement("tgt-rect")!]);
    API.executeAction(actionPasteStyles);

    const elementsMap = h.app.scene.getNonDeletedElementsMap();
    const afterRect = h.app.scene.getNonDeletedElement(
      "tgt-rect",
    ) as ExcalidrawBindableElement;
    const afterText = h.app.scene.getNonDeletedElement(
      "tgt-rect-text",
    ) as ExcalidrawTextElement;
    const afterSimple = h.app.scene.getNonDeletedElement(
      "tgt-simple-arrow",
    ) as ExcalidrawArrowElement;
    const afterElbow = h.app.scene.getNonDeletedElement(
      "tgt-elbow-arrow",
    ) as ExcalidrawElbowArrowElement;

    // Container must keep its grown height (not overwritten by un-grown clone!)
    expect(afterRect.height).toBeGreaterThan(40);
    expect(afterRect.height).toBeGreaterThanOrEqual(afterText.height);

    // Both simple and elbow arrows must re-route onto the grown container outline
    expect(
      distanceToElement(
        afterRect,
        elementsMap,
        getArrowEndGlobal(afterSimple, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(afterRect) + 2);
    expect(
      distanceToElement(
        afterRect,
        elementsMap,
        getArrowEndGlobal(afterElbow, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(afterRect) + 2);
  });

  it("actionPasteStyles re-routes both unselected elbow and co-selected simple arrows bound to a resized sticky note (and undoes cleanly)", () => {
    const longNoteText =
      "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma ".repeat(
        4,
      );
    const srcNote = API.createElement({
      type: "stickynote",
      id: "src-note",
      x: 600,
      y: 0,
      width: 200,
      height: 200,
      backgroundColor: "#a5d8ff",
      boundElements: [{ id: "src-note-label", type: "text" }],
    }) as ExcalidrawStickyNoteElement;
    const srcLabel = API.createElement({
      type: "text",
      id: "src-note-label",
      containerId: "src-note",
      x: 610,
      y: 10,
      text: "Big",
      fontSize: 36,
    }) as ExcalidrawTextElement;

    const tgtNote = API.createElement({
      type: "stickynote",
      id: "tgt-note",
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      boundElements: [
        { id: "tgt-note-label", type: "text" },
        { id: "note-unsel-elbow", type: "arrow" },
        { id: "note-cosel-simple", type: "arrow" },
      ],
    }) as ExcalidrawStickyNoteElement;
    const tgtLabel = API.createElement({
      type: "text",
      id: "tgt-note-label",
      containerId: "tgt-note",
      x: 10,
      y: 10,
      text: longNoteText,
      fontSize: 10,
    }) as ExcalidrawTextElement;
    const unselElbow = API.createElement({
      type: "arrow",
      id: "note-unsel-elbow",
      elbowed: true,
      x: 100,
      y: 206,
      width: 120,
      height: 150,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 150)],
      startBinding: {
        elementId: "tgt-note",
        fixedPoint: [0.5, 1],
        mode: "orbit",
      } as FixedPointBinding,
      endBinding: null,
    });
    const coselSimple = API.createElement({
      type: "arrow",
      id: "note-cosel-simple",
      x: 100,
      y: 206,
      width: 0,
      height: 200,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 200)],
      startBinding: {
        elementId: "tgt-note",
        fixedPoint: [0.5, 1],
        mode: "orbit",
      } as FixedPointBinding,
      endBinding: null,
    });

    API.setElements([
      srcNote,
      srcLabel,
      tgtNote,
      tgtLabel,
      unselElbow,
      coselSimple,
    ]);
    act(() => {
      updateStickyNoteLayout(
        h.app.scene.getNonDeletedElement(
          "src-note",
        ) as ExcalidrawStickyNoteElement,
        h.app.scene,
      );
      updateStickyNoteLayout(
        h.app.scene.getNonDeletedElement(
          "tgt-note",
        ) as ExcalidrawStickyNoteElement,
        h.app.scene,
      );
      const liveElbow = h.app.scene.getNonDeletedElement(
        "note-unsel-elbow",
      ) as ExcalidrawElbowArrowElement;
      h.app.scene.mutateElement(
        liveElbow,
        updateElbowArrowPoints(
          liveElbow,
          h.app.scene.getNonDeletedElementsMap(),
          {
            points: liveElbow.points,
          },
        ),
      );
      // Commit initial baseline to History/Store so Keyboard.undo() reverts only actionPasteStyles
      h.app.store.scheduleCapture();
      h.app.setState({});
    });

    const initialHeight = h.app.scene.getNonDeletedElement("tgt-note")!.height;

    API.setSelectedElements([h.app.scene.getNonDeletedElement("src-note")!]);
    API.executeAction(actionCopyStyles);

    // Select BOTH the sticky note AND the simple arrow together
    API.setSelectedElements([
      h.app.scene.getNonDeletedElement("tgt-note")!,
      h.app.scene.getNonDeletedElement("note-cosel-simple")!,
    ]);
    API.executeAction(actionPasteStyles);

    const elementsMap = h.app.scene.getNonDeletedElementsMap();
    const afterNote = h.app.scene.getNonDeletedElement(
      "tgt-note",
    ) as ExcalidrawStickyNoteElement;
    const afterUnselElbow = h.app.scene.getNonDeletedElement(
      "note-unsel-elbow",
    ) as ExcalidrawElbowArrowElement;
    const afterCoselSimple = h.app.scene.getNonDeletedElement(
      "note-cosel-simple",
    ) as ExcalidrawArrowElement;

    expect(afterNote.height).toBeGreaterThan(initialHeight + 20);
    expect(
      distanceToElement(
        afterNote,
        elementsMap,
        getArrowEndGlobal(afterUnselElbow, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(afterNote) + 2);
    expect(
      distanceToElement(
        afterNote,
        elementsMap,
        getArrowEndGlobal(afterCoselSimple, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(afterNote) + 2);

    // Undo must cleanly revert both sticky note height and bound arrow routes
    Keyboard.undo();
    const undoneMap = h.app.scene.getNonDeletedElementsMap();
    const undoneNote = h.app.scene.getNonDeletedElement(
      "tgt-note",
    ) as ExcalidrawStickyNoteElement;
    const undoneUnselElbow = h.app.scene.getNonDeletedElement(
      "note-unsel-elbow",
    ) as ExcalidrawElbowArrowElement;
    const undoneCoselSimple = h.app.scene.getNonDeletedElement(
      "note-cosel-simple",
    ) as ExcalidrawArrowElement;
    expect(undoneNote.height).toBeCloseTo(initialHeight, 2);
    expect(
      distanceToElement(
        undoneNote,
        undoneMap,
        getArrowEndGlobal(undoneUnselElbow, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(undoneNote) + 2);
    expect(
      distanceToElement(
        undoneNote,
        undoneMap,
        getArrowEndGlobal(undoneCoselSimple, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(undoneNote) + 2);
  });

  it("actionPasteStyles re-routes simple and elbow arrows bound to resized freestanding text", () => {
    const srcText = API.createElement({
      type: "text",
      id: "src-free-text",
      x: 500,
      y: 0,
      text: "Huge",
      fontSize: 40,
    });
    const tgtText = API.createElement({
      type: "text",
      id: "tgt-free-text",
      x: 0,
      y: 0,
      width: 50,
      height: 15,
      text: "Hello\nWorld",
      fontSize: 12,
      boundElements: [
        { id: "free-simple-arrow", type: "arrow" },
        { id: "free-elbow-arrow", type: "arrow" },
      ],
    });
    const simpleArrow = API.createElement({
      type: "arrow",
      id: "free-simple-arrow",
      x: 25,
      y: 21,
      width: 0,
      height: 150,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 150)],
      startBinding: {
        elementId: "tgt-free-text",
        fixedPoint: [0.5, 1],
        mode: "orbit",
      } as FixedPointBinding,
      endBinding: null,
    });
    const elbowArrow = API.createElement({
      type: "arrow",
      id: "free-elbow-arrow",
      elbowed: true,
      x: 25,
      y: 21,
      width: 120,
      height: 150,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 150)],
      startBinding: {
        elementId: "tgt-free-text",
        fixedPoint: [0.5, 1],
        mode: "orbit",
      } as FixedPointBinding,
      endBinding: null,
    });

    API.setElements([srcText, tgtText, simpleArrow, elbowArrow]);
    act(() => {
      const liveElbow = h.app.scene.getNonDeletedElement(
        "free-elbow-arrow",
      ) as ExcalidrawElbowArrowElement;
      h.app.scene.mutateElement(
        liveElbow,
        updateElbowArrowPoints(
          liveElbow,
          h.app.scene.getNonDeletedElementsMap(),
          {
            points: liveElbow.points,
          },
        ),
      );
    });

    const initialHeight =
      h.app.scene.getNonDeletedElement("tgt-free-text")!.height;

    API.setSelectedElements([
      h.app.scene.getNonDeletedElement("src-free-text")!,
    ]);
    API.executeAction(actionCopyStyles);

    API.setSelectedElements([
      h.app.scene.getNonDeletedElement("tgt-free-text")!,
    ]);
    API.executeAction(actionPasteStyles);

    const elementsMap = h.app.scene.getNonDeletedElementsMap();
    const afterText = h.app.scene.getNonDeletedElement(
      "tgt-free-text",
    ) as ExcalidrawTextElement;
    const afterSimple = h.app.scene.getNonDeletedElement(
      "free-simple-arrow",
    ) as ExcalidrawArrowElement;
    const afterElbow = h.app.scene.getNonDeletedElement(
      "free-elbow-arrow",
    ) as ExcalidrawElbowArrowElement;

    expect(afterText.height).toBeGreaterThan(initialHeight + 20);
    expect(
      distanceToElement(
        afterText,
        elementsMap,
        getArrowEndGlobal(afterSimple, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(afterText) + 2);
    expect(
      distanceToElement(
        afterText,
        elementsMap,
        getArrowEndGlobal(afterElbow, "start"),
      ),
    ).toBeLessThanOrEqual(getBindingGap(afterText) + 2);
  });

  it("actionPasteStyles re-wraps unselected arrow labels immutably without premature triggerUpdate and restores them on Undo", () => {
    const srcRect = API.createElement({
      type: "rectangle",
      id: "src-wide-rect",
      x: 600,
      y: 0,
      width: 200,
      height: 120,
      boundElements: [{ id: "src-wide-text", type: "text" }],
    });
    const srcText = API.createElement({
      type: "text",
      id: "src-wide-text",
      x: 610,
      y: 10,
      text: "Huge",
      fontSize: 40,
      containerId: "src-wide-rect",
    });
    const tgtRect = API.createElement({
      type: "rectangle",
      id: "tgt-wide-rect",
      x: 0,
      y: 0,
      width: 80,
      height: 80,
      angle: (-Math.PI / 2) as ExcalidrawBindableElement["angle"],
      boundElements: [
        { id: "tgt-wide-text", type: "text" },
        { id: "unsel-labeled-arrow", type: "arrow" },
      ],
    });
    const tgtText = API.createElement({
      type: "text",
      id: "tgt-wide-text",
      x: 10,
      y: 10,
      width: 60,
      height: 62.5,
      text: "One Two Three Four Five Six",
      fontSize: 10,
      containerId: "tgt-wide-rect",
    });
    const unselArrow = API.createElement({
      type: "arrow",
      id: "unsel-labeled-arrow",
      x: 86,
      y: 40,
      width: 420,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(420, 0)],
      startBinding: {
        elementId: "tgt-wide-rect",
        fixedPoint: [0.5, 1],
        mode: "orbit",
      } as FixedPointBinding,
      endBinding: null,
      boundElements: [{ id: "unsel-arrow-label", type: "text" }],
    });
    const arrowLabel = API.createElement({
      type: "text",
      id: "unsel-arrow-label",
      x: 170,
      y: 32,
      width: 250,
      height: 15,
      text: "Long Connector Label Text",
      fontSize: 12,
      containerId: "unsel-labeled-arrow",
    });

    API.setElements([
      srcRect,
      srcText,
      tgtRect,
      tgtText,
      unselArrow,
      arrowLabel,
    ]);
    act(() => {
      h.app.store.scheduleCapture();
      h.app.setState({});
    });

    const preLabelRef = h.app.scene.getNonDeletedElement(
      "unsel-arrow-label",
    ) as ExcalidrawTextElement;
    const initialLabelText = preLabelRef.text;
    const initialLabelHeight = preLabelRef.height;
    const initialLabelVersion = preLabelRef.version;

    API.setSelectedElements([
      h.app.scene.getNonDeletedElement("src-wide-rect")!,
    ]);
    API.executeAction(actionCopyStyles);

    API.setSelectedElements([
      h.app.scene.getNonDeletedElement("tgt-wide-rect")!,
    ]);

    let replaceCalled = false;
    let triggerCallsBeforeReplace = 0;
    const replaceSpy = vi
      .spyOn(h.app.scene, "replaceAllElements")
      .mockImplementation(function (this: typeof h.app.scene, nextElements) {
        replaceCalled = true;
        return Object.getPrototypeOf(h.app.scene).replaceAllElements.call(
          this,
          nextElements,
        );
      });
    const triggerSpy = vi
      .spyOn(h.app.scene, "triggerUpdate")
      .mockImplementation(function (this: typeof h.app.scene) {
        if (!replaceCalled) {
          triggerCallsBeforeReplace++;
        }
        return Object.getPrototypeOf(h.app.scene).triggerUpdate.call(this);
      });

    try {
      API.executeAction(actionPasteStyles);
    } finally {
      replaceSpy.mockRestore();
      triggerSpy.mockRestore();
    }

    // Blocker #2: no premature mid-action scene.triggerUpdate() before replaceAllElements
    expect(triggerCallsBeforeReplace).toBe(0);

    // Blocker #1: live pre-action arrow label object must never be mutated in place
    expect(preLabelRef.text).toBe(initialLabelText);
    expect(preLabelRef.height).toBe(initialLabelHeight);
    expect(preLabelRef.version).toBe(initialLabelVersion);

    const afterLabel = h.app.scene.getNonDeletedElement(
      "unsel-arrow-label",
    ) as ExcalidrawTextElement;
    expect(afterLabel.text).not.toBe(initialLabelText);
    expect(afterLabel.height).toBeGreaterThan(initialLabelHeight);

    // Blocker #1: Undo must cleanly restore the unselected arrow label
    Keyboard.undo();
    const undoneLabel = h.app.scene.getNonDeletedElement(
      "unsel-arrow-label",
    ) as ExcalidrawTextElement;
    expect(undoneLabel.text).toBe(initialLabelText);
    expect(undoneLabel.height).toBeCloseTo(initialLabelHeight, 2);
  });

  it("actionPasteStyles immediately re-routes unselected and co-selected bound arrows when strokeWidth/roundness change without mutating live refs (#135a)", () => {
    const srcStyled = API.createElement({
      type: "rectangle",
      id: "ps135a-src",
      x: 500,
      y: 0,
      width: 100,
      height: 100,
      strokeWidth: STROKE_WIDTH.bold,
      roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS },
    });
    const dstRect = API.createElement({
      type: "rectangle",
      id: "ps135a-dst",
      x: 0,
      y: 0,
      width: 120,
      height: 120,
      strokeWidth: STROKE_WIDTH.thin,
      roundness: null,
    });
    const elbowTarget = API.createElement({
      type: "rectangle",
      id: "ps135a-elbow-target",
      x: 0,
      y: 220,
      width: 120,
      height: 80,
      strokeWidth: STROKE_WIDTH.thin,
      roundness: null,
    });
    const unselCornerArrow = API.createElement({
      type: "arrow",
      id: "ps135a-unsel-arrow",
      x: 126,
      y: 126,
      width: 174,
      height: 174,
      strokeWidth: STROKE_WIDTH.thin,
      roundness: null,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(174, 174)],
      boundElements: [{ id: "ps135a-unsel-label", type: "text" }],
    }) as NonDeleted<ExcalidrawArrowElement>;
    const unselLabel = API.createElement({
      type: "text",
      id: "ps135a-unsel-label",
      x: 200,
      y: 200,
      width: 60,
      height: 20,
      fontSize: 16,
      text: "Edge",
      containerId: unselCornerArrow.id,
    });
    const coselArrow = API.createElement({
      type: "arrow",
      id: "ps135a-cosel-arrow",
      x: 126,
      y: 60,
      width: 174,
      height: 0,
      strokeWidth: STROKE_WIDTH.thin,
      roundness: null,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(174, 0)],
    }) as NonDeleted<ExcalidrawArrowElement>;
    const elbowArrow = API.createElement({
      type: "arrow",
      id: "ps135a-elbow",
      x: 126,
      y: 60,
      width: 56,
      height: 154,
      elbowed: true,
      roundness: null,
      startArrowhead: "arrow",
      endArrowhead: "arrow",
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(56, 154)],
    }) as NonDeleted<ExcalidrawElbowArrowElement>;

    API.setElements([
      srcStyled,
      dstRect,
      elbowTarget,
      unselCornerArrow,
      unselLabel,
      coselArrow,
      elbowArrow,
    ]);
    act(() => {
      const liveDst = h.app.scene.getNonDeletedElement(
        dstRect.id,
      ) as NonDeleted<ExcalidrawBindableElement>;
      const liveElbowTarget = h.app.scene.getNonDeletedElement(
        elbowTarget.id,
      ) as NonDeleted<ExcalidrawBindableElement>;
      const liveUnsel = h.app.scene.getNonDeletedElement(
        unselCornerArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      const liveCosel = h.app.scene.getNonDeletedElement(
        coselArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      const liveElbow = h.app.scene.getNonDeletedElement(
        elbowArrow.id,
      ) as NonDeleted<ExcalidrawElbowArrowElement>;

      bindBindingElementToFixedPoint(
        liveUnsel,
        liveDst,
        "start",
        [0.5, 0.5],
        h.app.scene,
      );
      updateBoundArrow(
        liveUnsel,
        h.app.scene,
        h.app.scene.getNonDeletedElementsMap(),
      );

      bindBindingElementToFixedPoint(
        liveCosel,
        liveDst,
        "start",
        [0.5, 0.5],
        h.app.scene,
      );
      updateBoundArrow(
        liveCosel,
        h.app.scene,
        h.app.scene.getNonDeletedElementsMap(),
      );

      bindBindingElementToFixedPoint(
        liveElbow,
        liveDst,
        "start",
        [1, 0.5],
        h.app.scene,
      );
      bindBindingElementToFixedPoint(
        liveElbow,
        liveElbowTarget,
        "end",
        [1, 0.5],
        h.app.scene,
      );
      updateBoundArrow(
        liveElbow,
        h.app.scene,
        h.app.scene.getNonDeletedElementsMap(),
      );

      h.app.store.scheduleCapture();
      h.app.setState({});
    });

    const preUnselRef = h.app.scene.getNonDeletedElement(
      unselCornerArrow.id,
    ) as ExcalidrawArrowElement;
    const preLabelRef = h.app.scene.getNonDeletedElement(
      unselLabel.id,
    ) as ExcalidrawTextElement;
    const preCoselRef = h.app.scene.getNonDeletedElement(
      coselArrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    const preElbowRef = h.app.scene.getNonDeletedElement(
      elbowArrow.id,
    ) as ExcalidrawElbowArrowElement;

    const preUnselX = preUnselRef.x;
    const preUnselY = preUnselRef.y;
    const preUnselVersion = preUnselRef.version;
    const preLabelVersion = preLabelRef.version;
    const preCoselX = preCoselRef.x;
    const preCoselVersion = preCoselRef.version;
    const preElbowVersion = preElbowRef.version;
    const preElbowBendX = preElbowRef.points[1][0];

    API.setSelectedElements([h.app.scene.getNonDeletedElement(srcStyled.id)!]);
    API.executeAction(actionCopyStyles);

    // Co-select [dstRect, coselArrow] while leaving unselCornerArrow & elbowArrow unselected
    API.setSelectedElements([
      h.app.scene.getNonDeletedElement(dstRect.id)!,
      preCoselRef,
    ]);
    API.executeAction(actionPasteStyles);

    // Pre-action live objects must NEVER be mutated in place
    expect(preUnselRef.x).toBe(preUnselX);
    expect(preUnselRef.version).toBe(preUnselVersion);
    expect(preLabelRef.version).toBe(preLabelVersion);
    expect(preCoselRef.x).toBe(preCoselX);
    expect(preCoselRef.version).toBe(preCoselVersion);
    expect(preElbowRef.version).toBe(preElbowVersion);

    const mapAfter = h.app.scene.getNonDeletedElementsMap();
    const dstAfter = mapAfter.get(
      dstRect.id,
    ) as NonDeleted<ExcalidrawBindableElement>;
    const unselAfter = mapAfter.get(
      unselCornerArrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    const coselAfter = mapAfter.get(
      coselArrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    const elbowAfter = mapAfter.get(
      elbowArrow.id,
    ) as NonDeleted<ExcalidrawElbowArrowElement>;

    expect(dstAfter.strokeWidth).toBe(STROKE_WIDTH.bold);
    expect(dstAfter.roundness).toEqual({ type: ROUNDNESS.ADAPTIVE_RADIUS });

    // Unselected corner arrow pulled inward by rounded corner & maintains exact bold gap
    expect(preUnselX - unselAfter.x).toBeGreaterThan(4);
    expect(preUnselY - unselAfter.y).toBeGreaterThan(4);
    expect(
      distanceToElement(
        dstAfter,
        mapAfter,
        pointFrom<GlobalPoint>(unselAfter.x, unselAfter.y),
      ),
    ).toBeCloseTo(getBindingGap(dstAfter), 1);

    // Co-selected arrow got pasted strokeWidth/roundness AND shifted outward by +1.5px bold gap
    expect(coselAfter.strokeWidth).toBe(STROKE_WIDTH.bold);
    expect(coselAfter.roundness).toEqual({
      type: ROUNDNESS.PROPORTIONAL_RADIUS,
    });
    expect(coselAfter.x - preCoselX).toBeCloseTo(
      (STROKE_WIDTH.bold - STROKE_WIDTH.thin) / 2,
      2,
    );

    // Unselected elbow arrow re-routed for bold gap
    const expectedElbow = updateElbowArrowPoints(elbowAfter, mapAfter, {
      points: [
        elbowAfter.points[0],
        elbowAfter.points[elbowAfter.points.length - 1],
      ],
    });
    const expectedElbowPts = expectedElbow.points ?? elbowAfter.points;
    expect(elbowAfter.points[1][0]).toBeGreaterThan(preElbowBendX + 5);
    expect(elbowAfter.points[1][0]).toBeCloseTo(expectedElbowPts[1][0], 2);

    const pastedUnselX = unselAfter.x;
    const pastedCoselX = coselAfter.x;

    // Undo + Redo restore exact pre-paste and post-paste endpoints with zero jump
    Keyboard.undo();
    expect(
      (
        h.app.scene.getNonDeletedElement(
          unselCornerArrow.id,
        ) as ExcalidrawArrowElement
      ).x,
    ).toBeCloseTo(preUnselX, 3);
    expect(
      (
        h.app.scene.getNonDeletedElement(
          coselArrow.id,
        ) as ExcalidrawArrowElement
      ).x,
    ).toBeCloseTo(preCoselX, 3);

    Keyboard.redo();
    expect(
      (
        h.app.scene.getNonDeletedElement(
          unselCornerArrow.id,
        ) as ExcalidrawArrowElement
      ).x,
    ).toBeCloseTo(pastedUnselX, 3);
    expect(
      (
        h.app.scene.getNonDeletedElement(
          coselArrow.id,
        ) as ExcalidrawArrowElement
      ).x,
    ).toBeCloseTo(pastedCoselX, 3);
  });

  it("actionCopyStyles falls back safely when an element was marked isDeleted in place (#135a)", () => {
    const rectA = API.createElement({
      type: "rectangle",
      id: "cs135a-a",
      x: 0,
      y: 0,
      width: 80,
      height: 60,
      strokeColor: "#111111",
    });
    const rectB = API.createElement({
      type: "rectangle",
      id: "cs135a-b",
      x: 120,
      y: 0,
      width: 80,
      height: 60,
      strokeColor: "#222222",
    });

    API.setElements([rectA, rectB]);
    const liveElements = h.app.scene.getElementsIncludingDeleted();
    const liveRectA = liveElements[0];

    // Mark rectA deleted in place (without replaceAllElements), setting hasInPlaceIsDeleted() = true
    // while keeping elements.length === nonDeletedElements.length === nonDeletedElementsMap.size
    act(() => {
      h.app.scene.mutateElement(liveRectA, { isDeleted: true });
    });
    expect(h.app.scene.hasInPlaceIsDeleted()).toBe(true);
    expect(liveElements.length).toBe(
      h.app.scene.getNonDeletedElements().length,
    );

    const getSelectedSpy = vi.spyOn(h.app.scene, "getSelectedElements");
    try {
      actionCopyStyles.perform(
        liveElements,
        {
          ...h.state,
          selectedElementIds: { [rectA.id]: true, [rectB.id]: true },
        },
        null,
        h.app,
      );
      expect(getSelectedSpy).not.toHaveBeenCalled();
    } finally {
      getSelectedSpy.mockRestore();
    }

    const copied = JSON.parse(copiedStyles)[0];
    expect(copied.id).toBe(rectA.id);
    expect(copied.strokeColor).toBe("#111111");
  });
});
