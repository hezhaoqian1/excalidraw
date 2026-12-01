import React from "react";
import { render as rtlRender } from "@testing-library/react";
import { vi } from "vitest";

import {
  CURSOR_TYPE,
  FONT_FAMILY,
  FONT_SIZES,
  KEYS,
  MIME_TYPES,
} from "@excalidraw/common";
import {
  CaptureUpdateAction,
  LinearElementEditor,
  isFrameLikeElement,
  isLineElement,
  isLinearElement,
  isTextElement,
} from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";

import type { LocalPoint } from "@excalidraw/math";
import type { FileId } from "@excalidraw/element/types";

import {
  actionAlignLeft,
  actionBindText,
  actionChangeBackgroundColor,
  actionChangeFontFamily,
  actionChangeFontSize,
  actionChangeStrokeColor,
  actionChangeViewBackgroundColor,
  actionClearCanvas,
  actionCopyStyles,
  actionDuplicateSelection,
  actionGroup,
  actionPasteStyles,
  actionToggleElementLock,
  actionToggleWrap,
  actionUnbindText,
  actionUngroup,
  distributeHorizontally,
  distributeVertically,
} from "../actions";
import { actionWrapTextInContainer } from "../actions/actionBoundText";
import { actionPaste } from "../actions/actionClipboard";
import { actionToggleCropEditor } from "../actions/actionCropEditor";
import { actionUnlockAllElements } from "../actions/actionElementLock";
import {
  actionRemoveAllElementsFromFrame,
  actionSelectAllElementsInFrame,
  actionWrapSelectionInFrame,
  unwrapFrame,
} from "../actions/actionFrame";
import { createRedoAction, createUndoAction } from "../actions/actionHistory";
import {
  actionToggleLinearEditor,
  actionTogglePolygon,
} from "../actions/actionLinearEditor";
import { actionLink } from "../actions/actionLink";
import { actionIncreaseFontSize } from "../actions/actionProperties";
import { actionTextAutoResize } from "../actions/actionTextAutoResize";
import { actionToggleShapeSwitch } from "../actions/actionToggleShapeSwitch";
import { createPasteEvent } from "../clipboard";
import {
  convertElementTypePopupAtom,
  convertElementTypes,
} from "../components/ConvertElementTypePopup";
import { getShapeActionPredicates } from "../components/shapeActionPredicates";
import { libraryItemsAtom } from "../data/library";
import { editorJotaiStore } from "../editor-jotai";
import { t } from "../i18n";
import { CommandPalette, Excalidraw } from "../index";

import { API } from "./helpers/api";
import { mockMermaidToExcalidraw } from "./helpers/mocks";
import { Keyboard, Pointer, UI } from "./helpers/ui";
import { getTextEditor, updateTextEditor } from "./queries/dom";
import {
  act,
  fireEvent,
  render,
  GlobalTestState,
  mockBoundingClientRect,
  restoreOriginalGetBoundingClientRect,
  waitFor,
} from "./test-utils";

const { h } = window;

const queryContainer = (selector: string) =>
  GlobalTestState.renderResult.container.querySelector(selector);

const mouse = new Pointer("mouse");
const touch = new Pointer("touch");
const pen = new Pointer("pen");
const pointerTypes = [mouse, touch, pen];

describe("view mode", () => {
  beforeEach(async () => {
    mockBoundingClientRect();
    await render(<Excalidraw handleKeyboardGlobally={true} />);
    await waitFor(() => expect(h.state.width).toBe(200));
  });

  afterEach(() => {
    restoreOriginalGetBoundingClientRect();
  });

  it("after switching to view mode – cursor type should be pointer", async () => {
    API.setAppState({ viewModeEnabled: true });
    expect(GlobalTestState.interactiveCanvas.style.cursor).toBe(
      CURSOR_TYPE.GRAB,
    );
  });

  it("after switching to view mode, moving, clicking, and pressing space key – cursor type should be pointer", async () => {
    API.setAppState({ viewModeEnabled: true });

    pointerTypes.forEach((pointerType) => {
      const pointer = pointerType;
      pointer.reset();
      pointer.move(100, 100);
      pointer.click();
      Keyboard.keyPress(KEYS.SPACE);
      expect(GlobalTestState.interactiveCanvas.style.cursor).toBe(
        CURSOR_TYPE.GRAB,
      );
    });
  });

  it("dispatches pointer events to custom tools in view mode", () => {
    const onPointerDown = vi.fn();
    const onPointerUp = vi.fn();

    GlobalTestState.renderResult.rerender(
      <Excalidraw
        handleKeyboardGlobally={true}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
      />,
    );

    API.setAppState({ viewModeEnabled: true });
    act(() => {
      h.app.setActiveTool({
        type: "custom",
        customType: "comment",
        locked: true,
      });
    });
    expect(h.app.isInteractionEnabled()).toBe(true);

    const { scrollX, scrollY } = h.state;

    mouse.reset();
    mouse.downAt(50, 50);
    mouse.moveTo(100, 100);
    mouse.upAt(100, 100);

    expect(onPointerDown).toHaveBeenCalledTimes(1);
    expect(onPointerDown.mock.calls[0][0]).toMatchObject({
      type: "custom",
      customType: "comment",
    });
    expect(onPointerUp).toHaveBeenCalledTimes(1);
    expect(onPointerUp.mock.calls[0][0]).toMatchObject({
      type: "custom",
      customType: "comment",
    });
    expect([h.state.scrollX, h.state.scrollY]).toEqual([scrollX, scrollY]);
  });

  it("cursor should stay as grabbing type when hovering over canvas elements", async () => {
    // create a rectangle, then hover over it – cursor should be
    // move type for mouse and grab for touch & pen
    // then switch to view-mode and cursor should be grabbing type
    UI.createElement("rectangle", { size: 100 });

    pointerTypes.forEach((pointerType) => {
      const pointer = pointerType;

      pointer.moveTo(50, 50);
      // eslint-disable-next-line dot-notation
      if (pointerType["pointerType"] === "mouse") {
        expect(GlobalTestState.interactiveCanvas.style.cursor).toBe(
          CURSOR_TYPE.MOVE,
        );
      } else {
        expect(GlobalTestState.interactiveCanvas.style.cursor).toBe(
          CURSOR_TYPE.GRAB,
        );
      }

      API.setAppState({ viewModeEnabled: true });
      expect(GlobalTestState.interactiveCanvas.style.cursor).toBe(
        CURSOR_TYPE.GRAB,
      );
    });
  });

  it("submits active text editing when entering view mode", async () => {
    const text = API.createElement({
      type: "text",
      text: "before",
      x: 20,
      y: 20,
    });
    API.setElements([text]);
    API.setSelectedElements([text]);
    Keyboard.keyPress(KEYS.ENTER);

    const editor = await getTextEditor();
    updateTextEditor(editor, "committed before view mode");

    GlobalTestState.renderResult.rerender(
      <Excalidraw viewModeEnabled={true} handleKeyboardGlobally={true} />,
    );

    await waitFor(() => {
      expect(h.state.editingTextElement).toBe(null);
      expect(queryContainer(".excalidraw-wysiwyg")).toBe(null);
    });
    expect(h.elements.find((element) => element.id === text.id)).toMatchObject({
      originalText: "committed before view mode",
    });
  });

  it("commits frame-name editing when entering view mode", async () => {
    const frame = API.createElement({
      type: "frame",
      x: 20,
      y: 30,
      width: 80,
      height: 50,
    });
    API.setElements([frame]);
    API.updateElement(frame, { name: "before" });
    API.setAppState({ editingFrame: frame.id });

    const frameNameInput = await waitFor(() => {
      const input = queryContainer(".frame-name input");
      expect(input).not.toBe(null);
      return input as HTMLInputElement;
    });
    fireEvent.change(frameNameInput, { target: { value: "  committed  " } });

    API.setAppState({ viewModeEnabled: true });

    await waitFor(() => {
      expect(h.state.editingFrame).toBe(null);
      expect(queryContainer(".frame-name input")).toBe(null);
    });
    expect(h.elements.find((element) => element.id === frame.id)).toMatchObject(
      { name: "committed" },
    );
  });

  it("blocks actionPasteStyles and actionProperties mutations when viewModeEnabled is true (#91b-1)", () => {
    const sourceRect = API.createElement({
      type: "rectangle",
      id: "vm-style-src",
      x: 10,
      y: 10,
      width: 80,
      height: 60,
      strokeColor: "#e03131",
      backgroundColor: "#a5d8ff",
    });
    const targetRect = API.createElement({
      type: "rectangle",
      id: "vm-style-dst",
      x: 120,
      y: 10,
      width: 80,
      height: 60,
      strokeColor: "#1e1e1e",
      backgroundColor: "transparent",
    });
    const textEl = API.createElement({
      type: "text",
      id: "vm-style-text",
      x: 20,
      y: 100,
      width: 80,
      height: 25,
      text: "hello",
      fontSize: FONT_SIZES.md,
      fontFamily: FONT_FAMILY.Excalifont,
    });

    API.updateScene({
      elements: [sourceRect, targetRect, textEl],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    API.setSelectedElements([h.scene.getNonDeletedElement(sourceRect.id)!]);
    API.executeAction(actionCopyStyles);

    API.setAppState({ viewModeEnabled: true });
    API.setSelectedElements([
      h.scene.getNonDeletedElement(targetRect.id)!,
      h.scene.getNonDeletedElement(textEl.id)!,
    ]);
    expect(API.getSelectedElements().length).toBe(2);

    const rectVersionBefore = h.scene.getNonDeletedElement(
      targetRect.id,
    )!.version;
    const textVersionBefore = h.scene.getNonDeletedElement(textEl.id)!.version;
    const undoLenBefore = API.getUndoStack().length;

    act(() => {
      h.app.actionManager.executeAction(actionPasteStyles, "api");
      h.app.actionManager.executeAction(actionChangeStrokeColor, "api", {
        color: "#2f9e44",
      });
      h.app.actionManager.executeAction(actionChangeBackgroundColor, "api", {
        color: "#ffc9c9",
      });
      h.app.actionManager.executeAction(
        actionChangeFontSize,
        "api",
        FONT_SIZES.xl,
      );
      h.app.actionManager.executeAction(actionIncreaseFontSize, "api");
      h.app.actionManager.executeAction(actionChangeFontFamily, "api", {
        currentItemFontFamily: FONT_FAMILY.Helvetica,
        currentHoveredFontFamily: null,
      });
    });

    const afterRect = h.scene.getNonDeletedElement(targetRect.id)!;
    const afterText = h.scene.getNonDeletedElement(textEl.id);
    if (!afterText || !isTextElement(afterText)) {
      throw new Error("Expected text element");
    }
    expect(afterRect.strokeColor).toBe("#1e1e1e");
    expect(afterRect.backgroundColor).toBe("transparent");
    expect(afterRect.version).toBe(rectVersionBefore);
    expect(afterText.fontSize).toBe(FONT_SIZES.md);
    expect(afterText.fontFamily).toBe(FONT_FAMILY.Excalifont);
    expect(afterText.version).toBe(textVersionBefore);
    expect(API.getUndoStack().length).toBe(undoLenBefore);
  });

  it("blocks bound text, auto-resize, toggleWrap, group/ungroup, align/distribute, shape switch, flowchart, and duplicate in viewModeEnabled (#91b-2)", () => {
    const labeledRect = API.createElement({
      type: "rectangle",
      id: "vm-labeled-rect",
      x: 0,
      y: 0,
      width: 120,
      height: 80,
      boundElements: [{ id: "vm-labeled-txt", type: "text" }],
    });
    const labeledTxt = API.createElement({
      type: "text",
      id: "vm-labeled-txt",
      x: 20,
      y: 25,
      text: "label",
      containerId: labeledRect.id,
    });
    const freeRect = API.createElement({
      type: "rectangle",
      id: "vm-free-rect",
      x: 160,
      y: 0,
      width: 100,
      height: 80,
    });
    const freeRect2 = API.createElement({
      type: "rectangle",
      id: "vm-free-rect-2",
      x: 340,
      y: 60,
      width: 100,
      height: 80,
    });
    const freeText = {
      ...API.createElement({
        type: "text",
        id: "vm-free-txt",
        x: 160,
        y: 120,
        width: 80,
        text: "free text wrapping",
      }),
      autoResize: false,
    };
    const groupedA = API.createElement({
      type: "rectangle",
      id: "vm-grp-a",
      x: 0,
      y: 220,
      width: 60,
      height: 60,
      groupIds: ["vm-g1"],
    });
    const groupedB = API.createElement({
      type: "rectangle",
      id: "vm-grp-b",
      x: 80,
      y: 220,
      width: 60,
      height: 60,
      groupIds: ["vm-g1"],
    });
    const line = API.createElement({
      type: "line",
      id: "vm-line",
      x: 200,
      y: 220,
      width: 100,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
    });

    API.updateScene({
      elements: [
        labeledRect,
        labeledTxt,
        freeRect,
        freeRect2,
        freeText,
        groupedA,
        groupedB,
        line,
      ],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    // Enable viewMode FIRST so terminateActiveInteraction does not clear test selection
    API.setAppState({ viewModeEnabled: true });

    const countBefore = h.elements.filter((el) => !el.isDeleted).length;
    const undoLenBefore = API.getUndoStack().length;

    // 1. actionUnbindText & actionToggleWrap on labeledRect
    API.setSelectedElements([h.scene.getNonDeletedElement(labeledRect.id)!]);
    expect(API.getSelectedElements().length).toBeGreaterThan(0);
    expect(h.app.actionManager.isActionEnabled(actionUnbindText)).toBe(false);
    expect(h.app.actionManager.isActionEnabled(actionToggleWrap)).toBe(false);
    act(() => {
      h.app.actionManager.executeAction(actionUnbindText, "api");
      h.app.actionManager.executeAction(actionToggleWrap, "api");
    });
    Keyboard.keyPress(KEYS.W);
    const liveLbl = h.scene.getNonDeletedElement(labeledTxt.id);
    if (!liveLbl || !isTextElement(liveLbl)) {
      throw new Error("Expected bound text");
    }
    expect(liveLbl.containerId).toBe(labeledRect.id);

    // 2. actionBindText on [freeText, freeRect]
    API.setSelectedElements([
      h.scene.getNonDeletedElement(freeText.id)!,
      h.scene.getNonDeletedElement(freeRect.id)!,
    ]);
    expect(API.getSelectedElements().length).toBe(2);
    expect(h.app.actionManager.isActionEnabled(actionBindText)).toBe(false);
    act(() => {
      h.app.actionManager.executeAction(actionBindText, "api");
    });
    const liveFreeTxt = h.scene.getNonDeletedElement(freeText.id);
    if (!liveFreeTxt || !isTextElement(liveFreeTxt)) {
      throw new Error("Expected free text");
    }
    expect(liveFreeTxt.containerId).toBeNull();

    // 3. actionWrapTextInContainer & actionTextAutoResize on [freeText]
    API.setSelectedElements([h.scene.getNonDeletedElement(freeText.id)!]);
    expect(API.getSelectedElements().length).toBe(1);
    expect(h.app.actionManager.isActionEnabled(actionWrapTextInContainer)).toBe(
      false,
    );
    expect(h.app.actionManager.isActionEnabled(actionTextAutoResize)).toBe(
      false,
    );
    act(() => {
      h.app.actionManager.executeAction(actionWrapTextInContainer, "api");
      h.app.actionManager.executeAction(actionTextAutoResize, "api");
    });
    Keyboard.withModifierKeys({ alt: true }, () => {
      Keyboard.keyPress(KEYS.W);
    });
    const liveFreeTxtAfter = h.scene.getNonDeletedElement(freeText.id);
    if (!liveFreeTxtAfter || !isTextElement(liveFreeTxtAfter)) {
      throw new Error("Expected free text");
    }
    expect(liveFreeTxtAfter.autoResize).toBe(false);
    expect(liveFreeTxtAfter.containerId).toBeNull();

    // 4. actionGroup, actionAlignLeft, distributeHorizontally/Vertically, shapeActionPredicates.distribute
    API.setSelectedElements([
      h.scene.getNonDeletedElement(labeledRect.id)!,
      h.scene.getNonDeletedElement(freeRect.id)!,
      h.scene.getNonDeletedElement(freeRect2.id)!,
    ]);
    expect(API.getSelectedElements().length).toBe(3);
    expect(h.app.actionManager.isActionEnabled(actionGroup)).toBe(false);
    expect(h.app.actionManager.isActionEnabled(actionAlignLeft)).toBe(false);
    expect(h.app.actionManager.isActionEnabled(distributeHorizontally)).toBe(
      false,
    );
    expect(h.app.actionManager.isActionEnabled(distributeVertically)).toBe(
      false,
    );
    expect(
      getShapeActionPredicates(
        h.state,
        [
          h.scene.getNonDeletedElement(labeledRect.id)!,
          h.scene.getNonDeletedElement(freeRect.id)!,
          h.scene.getNonDeletedElement(freeRect2.id)!,
        ],
        h.scene.getNonDeletedElementsMap(),
        h.app,
      ).distribute,
    ).toBe(false);
    act(() => {
      h.app.actionManager.executeAction(actionGroup, "api");
      h.app.actionManager.executeAction(actionAlignLeft, "api");
      h.app.actionManager.executeAction(distributeHorizontally, "api");
      h.app.actionManager.executeAction(distributeVertically, "api");
    });
    expect(h.scene.getNonDeletedElement(freeRect.id)).toMatchObject({
      x: 160,
      y: 0,
      groupIds: [],
    });
    expect(h.scene.getNonDeletedElement(freeRect2.id)).toMatchObject({
      x: 340,
      y: 60,
      groupIds: [],
    });

    // 5. actionUngroup on [groupedA, groupedB]
    API.setAppState({
      selectedElementIds: { [groupedA.id]: true, [groupedB.id]: true },
      selectedGroupIds: { "vm-g1": true },
    });
    expect(API.getSelectedElements().length).toBe(2);
    expect(h.app.actionManager.isActionEnabled(actionUngroup)).toBe(false);
    act(() => {
      h.app.actionManager.executeAction(actionUngroup, "api");
    });
    expect(h.scene.getNonDeletedElement(groupedA.id)!.groupIds).toEqual([
      "vm-g1",
    ]);

    // 6. Shape switch (actionToggleShapeSwitch, convertElementTypes, Tab) & Flowchart (Ctrl+Arrow) & Duplicate
    API.setSelectedElements([h.scene.getNonDeletedElement(freeRect.id)!]);
    expect(API.getSelectedElements().length).toBe(1);
    expect(h.app.actionManager.isActionEnabled(actionToggleShapeSwitch)).toBe(
      false,
    );
    act(() => {
      h.app.actionManager.executeAction(actionToggleShapeSwitch, "api");
    });
    expect(editorJotaiStore.get(convertElementTypePopupAtom)).toBeNull();
    expect(
      convertElementTypes(h.app, {
        conversionType: "generic",
        nextType: "diamond",
      }),
    ).toBe(false);
    h.app.focusContainer();
    Keyboard.keyPress(KEYS.TAB);
    Keyboard.keyPress(KEYS.TAB);
    expect(editorJotaiStore.get(convertElementTypePopupAtom)).toBeNull();
    expect(h.scene.getNonDeletedElement(freeRect.id)!.type).toBe("rectangle");

    // Flowchart Ctrl+Arrow
    Keyboard.withModifierKeys({ ctrl: true }, () => {
      Keyboard.keyDown(KEYS.ARROW_RIGHT);
      Keyboard.keyUp(KEYS.ARROW_RIGHT);
    });
    Keyboard.keyUp("Control");
    expect(h.scene.getNonDeletedElement(freeRect.id)!.boundElements).toBeNull();

    // Duplicate selection (normal)
    act(() => {
      h.app.actionManager.executeAction(actionDuplicateSelection, "api");
    });

    // Duplicate selection (linear point editing)
    const liveLine = h.scene.getNonDeletedElement(line.id);
    if (!liveLine || !isLinearElement(liveLine)) {
      throw new Error("Expected linear element");
    }
    API.setAppState({
      selectedElementIds: { [liveLine.id]: true },
      selectedLinearElement: {
        ...new LinearElementEditor(
          liveLine,
          h.scene.getNonDeletedElementsMap(),
        ),
        isEditing: true,
        selectedPointsIndices: [0],
      },
    });
    act(() => {
      h.app.actionManager.executeAction(actionDuplicateSelection, "api");
    });
    const lineAfter = h.scene.getNonDeletedElement(line.id);
    if (!lineAfter || !isLinearElement(lineAfter)) {
      throw new Error("Expected linear element");
    }
    expect(lineAfter.points).toHaveLength(2);
    expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(countBefore);
    expect(API.getUndoStack().length).toBe(undoLenBefore);
  });

  it("CommandPalette hides shapeSwitch and libraryCommands when viewModeEnabled is true (#91b-2)", async () => {
    await render(
      <Excalidraw handleKeyboardGlobally={true}>
        <CommandPalette />
      </Excalidraw>,
    );

    const rect = API.createElement({
      type: "rectangle",
      id: "vm-cp-rect",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
    });
    API.setElements([rect]);

    const libRect = API.createElement({
      type: "rectangle",
      id: "vm-lib-rect",
      x: 0,
      y: 0,
      width: 50,
      height: 50,
    });
    const prevLibraryState = editorJotaiStore.get(libraryItemsAtom);

    try {
      act(() => {
        editorJotaiStore.set(libraryItemsAtom, {
          status: "loaded",
          isInitialized: true,
          libraryItems: [
            {
              id: "vm-lib-item-1",
              status: "unpublished",
              created: Date.now(),
              name: "AlphaWidget",
              elements: [libRect],
            },
          ],
        });
      });

      // Enable viewMode FIRST, then select rect and open CommandPalette
      API.setAppState({ viewModeEnabled: true });
      API.setSelectedElements([h.scene.getNonDeletedElement(rect.id)!]);
      expect(API.getSelectedElements().length).toBe(1);
      API.setAppState({ openDialog: { name: "commandPalette" } });

      const initialLabels = await waitFor(() => {
        const items = Array.from(
          h.app.ownerDocument.querySelectorAll(".command-item .name"),
        ).map((el) => el.textContent?.trim() ?? "");
        expect(items.length).toBeGreaterThan(0);
        return items;
      });
      expect(initialLabels).not.toContain(t("labels.shapeSwitch"));

      // Search (> 1 chars) to trigger the libraryCommands branch in CommandPalette
      const searchInput =
        h.app.ownerDocument.querySelector<HTMLInputElement>(
          ".command-search-input input",
        ) ??
        h.app.ownerDocument.querySelector<HTMLInputElement>(
          ".command-palette-dialog input",
        );
      expect(searchInput).not.toBeNull();
      fireEvent.change(searchInput!, { target: { value: "AlphaWidget" } });

      await waitFor(() => {
        const items = Array.from(
          h.app.ownerDocument.querySelectorAll(".command-item .name"),
        ).map((el) => el.textContent?.trim() ?? "");
        expect(items).not.toContain("AlphaWidget");
      });
    } finally {
      act(() => {
        editorJotaiStore.set(libraryItemsAtom, prevLibraryState);
      });
    }
  });

  it("blocks frame actions and MagicFrame tool/generation when viewModeEnabled is true (#94)", () => {
    const generate = vi.fn().mockResolvedValue({ html: "<html></html>" });
    h.app.setPlugins({ diagramToCode: { generate } });

    const frame = API.createElement({
      type: "frame",
      id: "vm94-frame",
      x: 0,
      y: 0,
      width: 240,
      height: 160,
    });
    const childA = API.createElement({
      type: "rectangle",
      id: "vm94-child-a",
      x: 20,
      y: 20,
      width: 60,
      height: 40,
      frameId: frame.id,
    });
    const childB = API.createElement({
      type: "rectangle",
      id: "vm94-child-b",
      x: 110,
      y: 20,
      width: 60,
      height: 40,
      frameId: frame.id,
    });
    const freeRect = API.createElement({
      type: "rectangle",
      id: "vm94-free-rect",
      x: 300,
      y: 20,
      width: 80,
      height: 60,
    });
    const magicFrame = API.createElement({
      type: "magicframe",
      id: "vm94-mf",
      x: 0,
      y: 220,
      width: 240,
      height: 160,
    });
    const mfChild = API.createElement({
      type: "rectangle",
      id: "vm94-mf-child",
      x: 40,
      y: 260,
      width: 60,
      height: 40,
      frameId: magicFrame.id,
    });

    API.updateScene({
      elements: [childA, childB, frame, freeRect, mfChild, magicFrame],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    // Positive control: edit mode renders the Convert to code button on an unlocked MagicFrame
    API.setSelectedElements([h.scene.getNonDeletedElement(magicFrame.id)!]);
    expect(
      h.app.ownerDocument.querySelector(
        `button[title="${t("labels.convertToCode")}"]`,
      ),
    ).not.toBeNull();

    // Enable viewMode FIRST so terminateActiveInteraction does not clear test selection
    API.setAppState({ viewModeEnabled: true });

    const countBefore = h.elements.filter((el) => !el.isDeleted).length;
    const undoLenBefore = API.getUndoStack().length;
    const initialTool = h.state.activeTool.type;

    // 1. Frame selected: selectAllElementsInFrame, removeAllElementsFromFrame, wrapSelectionInFrame, direct unwrapFrame
    const liveFrame = h.scene.getNonDeletedElement(frame.id);
    if (!liveFrame || !isFrameLikeElement(liveFrame)) {
      throw new Error("Expected frame element");
    }
    const childAVerBefore = h.scene.getNonDeletedElement(childA.id)!.version;
    const childBVerBefore = h.scene.getNonDeletedElement(childB.id)!.version;

    API.setSelectedElements([liveFrame]);
    expect(API.getSelectedElements().map((el) => el.id)).toEqual([frame.id]);
    expect(
      h.app.actionManager.isActionEnabled(actionSelectAllElementsInFrame),
    ).toBe(false);
    expect(
      h.app.actionManager.isActionEnabled(actionRemoveAllElementsFromFrame),
    ).toBe(false);
    expect(
      h.app.actionManager.isActionEnabled(actionWrapSelectionInFrame),
    ).toBe(false);

    act(() => {
      h.app.actionManager.executeAction(actionSelectAllElementsInFrame, "api");
      h.app.actionManager.executeAction(
        actionRemoveAllElementsFromFrame,
        "api",
      );
      h.app.actionManager.executeAction(actionWrapSelectionInFrame, "api");
    });

    expect(API.getSelectedElements().map((el) => el.id)).toEqual([frame.id]);
    expect(h.scene.getNonDeletedElement(frame.id)).not.toBeNull();
    expect(h.scene.getNonDeletedElement(childA.id)!.frameId).toBe(frame.id);
    expect(h.scene.getNonDeletedElement(childA.id)!.version).toBe(
      childAVerBefore,
    );
    expect(h.scene.getNonDeletedElement(childB.id)!.frameId).toBe(frame.id);
    expect(h.scene.getNonDeletedElement(childB.id)!.version).toBe(
      childBVerBefore,
    );
    expect(unwrapFrame(h.elements, h.state, liveFrame, h.app)).toBe(false);
    expect(h.scene.getNonDeletedElement(frame.id)).not.toBeNull();

    // 2. All children selected & free rect selected: actionWrapSelectionInFrame blocked
    API.setSelectedElements([
      h.scene.getNonDeletedElement(childA.id)!,
      h.scene.getNonDeletedElement(childB.id)!,
    ]);
    expect(
      h.app.actionManager.isActionEnabled(actionWrapSelectionInFrame),
    ).toBe(false);
    act(() => {
      h.app.actionManager.executeAction(actionWrapSelectionInFrame, "api");
    });
    expect(h.scene.getNonDeletedElement(frame.id)).not.toBeNull();
    expect(h.scene.getNonDeletedElement(childA.id)!.frameId).toBe(frame.id);

    // 3. onMagicframeToolSelect blocked in view mode for empty selection, free rect, and selected MagicFrame
    API.setSelectedElements([]);
    act(() => {
      h.app.onMagicframeToolSelect();
    });
    expect(h.state.activeTool.type).toBe(initialTool);
    expect(generate).not.toHaveBeenCalled();

    const freeRectVerBefore = h.scene.getNonDeletedElement(
      freeRect.id,
    )!.version;
    API.setSelectedElements([h.scene.getNonDeletedElement(freeRect.id)!]);
    act(() => {
      h.app.onMagicframeToolSelect();
    });
    expect(h.state.activeTool.type).toBe(initialTool);
    expect(h.scene.getNonDeletedElement(freeRect.id)!.frameId).toBeNull();
    expect(h.scene.getNonDeletedElement(freeRect.id)!.version).toBe(
      freeRectVerBefore,
    );
    expect(generate).not.toHaveBeenCalled();

    API.setSelectedElements([h.scene.getNonDeletedElement(magicFrame.id)!]);
    expect(
      h.app.ownerDocument.querySelector(
        `button[title="${t("labels.convertToCode")}"]`,
      ),
    ).toBeNull();
    act(() => {
      h.app.onMagicframeToolSelect();
    });
    expect(h.state.activeTool.type).toBe(initialTool);
    expect(generate).not.toHaveBeenCalled();

    expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(countBefore);
    expect(API.getUndoStack().length).toBe(undoLenBefore);
  });

  it("blocks lock/unlockAll and editor panels (link, crop, linear, polygon) when viewModeEnabled is true (#95a)", () => {
    const unlockedRect = API.createElement({
      type: "rectangle",
      id: "vm95a-unlocked-rect",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      locked: false,
    });
    const lockedRect = API.createElement({
      type: "rectangle",
      id: "vm95a-locked-rect",
      x: 150,
      y: 0,
      width: 100,
      height: 80,
      locked: true,
    });
    const unlockedImage = API.createElement({
      type: "image",
      id: "vm95a-unlocked-image",
      x: 0,
      y: 120,
      width: 100,
      height: 80,
      locked: false,
    });
    const unlockedPolygon = API.createElement({
      type: "line",
      id: "vm95a-unlocked-poly",
      x: 150,
      y: 120,
      width: 100,
      height: 100,
      points: [
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(100, 0),
        pointFrom<LocalPoint>(100, 100),
        pointFrom<LocalPoint>(0, 0),
      ],
      polygon: true,
      locked: false,
    });

    API.updateScene({
      elements: [unlockedRect, lockedRect, unlockedImage, unlockedPolygon],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    API.setAppState({ viewModeEnabled: true });

    // 1. actionToggleElementLock and actionLink blocked in viewMode
    API.setSelectedElements([h.scene.getNonDeletedElement(unlockedRect.id)!]);
    expect(h.app.actionManager.isActionEnabled(actionToggleElementLock)).toBe(
      false,
    );
    act(() => {
      h.app.actionManager.executeAction(actionToggleElementLock, "api");
    });
    Keyboard.withModifierKeys({ ctrl: true, shift: true }, () => {
      Keyboard.keyPress(KEYS.L);
    });
    expect(h.scene.getNonDeletedElement(unlockedRect.id)!.locked).toBe(false);

    expect(
      actionLink.PanelComponent!({
        elements: h.elements,
        appState: h.state,
        updateData: vi.fn(),
        appProps: h.app.props,
        app: h.app,
        renderAction: h.app.actionManager.renderAction,
      }),
    ).toBeNull();

    // 2. actionToggleCropEditor blocked in viewMode
    API.setSelectedElements([h.scene.getNonDeletedElement(unlockedImage.id)!]);
    expect(h.app.actionManager.isActionEnabled(actionToggleCropEditor)).toBe(
      false,
    );
    expect(
      actionToggleCropEditor.PanelComponent!({
        elements: h.elements,
        appState: h.state,
        updateData: vi.fn(),
        appProps: h.app.props,
        app: h.app,
        renderAction: h.app.actionManager.renderAction,
      }),
    ).toBeNull();
    act(() => {
      h.app.actionManager.executeAction(actionToggleCropEditor, "api");
    });
    expect(h.state.croppingElementId).toBeNull();

    // 3. actionToggleLinearEditor and actionTogglePolygon blocked in viewMode
    const livePoly = h.scene.getNonDeletedElement(unlockedPolygon.id)!;
    const polyVerBefore = livePoly.version;
    API.setSelectedElements([livePoly]);
    expect(h.app.actionManager.isActionEnabled(actionToggleLinearEditor)).toBe(
      false,
    );
    expect(
      actionToggleLinearEditor.PanelComponent!({
        elements: h.elements,
        appState: h.state,
        updateData: vi.fn(),
        appProps: h.app.props,
        app: h.app,
        renderAction: h.app.actionManager.renderAction,
      }),
    ).toBeNull();
    expect(h.app.actionManager.isActionEnabled(actionTogglePolygon)).toBe(
      false,
    );
    expect(
      actionTogglePolygon.PanelComponent!({
        elements: h.elements,
        appState: h.state,
        updateData: vi.fn(),
        appProps: h.app.props,
        app: h.app,
        renderAction: h.app.actionManager.renderAction,
      }),
    ).toBeNull();
    act(() => {
      h.app.actionManager.executeAction(actionToggleLinearEditor, "api");
      h.app.actionManager.executeAction(actionTogglePolygon, "api");
    });
    expect(h.state.selectedLinearElement?.isEditing ?? false).toBe(false);
    const polyAfter = h.scene.getNonDeletedElement(unlockedPolygon.id);
    if (!polyAfter || !isLineElement(polyAfter)) {
      throw new Error("Expected line element");
    }
    expect(polyAfter.polygon).toBe(true);
    expect(polyAfter.version).toBe(polyVerBefore);

    // 4. actionUnlockAllElements blocked in viewMode
    API.setSelectedElements([]);
    expect(h.app.actionManager.isActionEnabled(actionUnlockAllElements)).toBe(
      false,
    );
    act(() => {
      h.app.actionManager.executeAction(actionUnlockAllElements, "api");
    });
    expect(h.scene.getNonDeletedElement(lockedRect.id)!.locked).toBe(true);
  });

  it("blocks canvas bg/clear, clipboard paste/split, and undo/redo when viewModeEnabled is true (#95b)", async () => {
    const origElementFromPoint = h.app.ownerDocument.elementFromPoint;
    Object.assign(h.app.ownerDocument, {
      elementFromPoint: () => GlobalTestState.canvas,
    });

    try {
      const unlockedRect = API.createElement({
        type: "rectangle",
        id: "vm95-unlocked-rect",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        locked: false,
      });
      const lockedRect = API.createElement({
        type: "rectangle",
        id: "vm95-locked-rect",
        x: 150,
        y: 0,
        width: 100,
        height: 80,
        locked: true,
      });
      const extraRect = API.createElement({
        type: "rectangle",
        id: "vm95-extra-rect",
        x: 300,
        y: 0,
        width: 60,
        height: 60,
        locked: false,
      });

      // Build both undo and redo stack entries before entering view mode
      API.updateScene({
        elements: [unlockedRect, lockedRect],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      API.updateScene({
        elements: [unlockedRect, lockedRect, extraRect],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      const undoAction = createUndoAction(h.history);
      const redoAction = createRedoAction(h.history);
      act(() => {
        h.app.actionManager.executeAction(undoAction, "api");
      });
      expect(API.getUndoStack().length).toBeGreaterThanOrEqual(1);
      expect(API.getRedoStack().length).toBeGreaterThanOrEqual(1);

      // Paste multiline text in edit mode so the split toast is live before entering view mode
      h.app.focusContainer();
      API.setAppState({ splitOnPaste: false });
      await act(async () => {
        await h.app.clipboard.pasteFromClipboard(
          createPasteEvent({ types: { "text/plain": "first\nsecond" } }),
        );
      });
      const splitButton = await waitFor(() => {
        const btn =
          h.app.ownerDocument.querySelector<HTMLButtonElement>(
            ".Toast__action",
          );
        expect(btn).not.toBeNull();
        return btn!;
      });
      const pastedText = API.getSelectedElement();
      expect(pastedText.type).toBe("text");

      // Re-create a redo entry after paste by adding and undoing a temporary step
      const tempRect = API.createElement({
        type: "rectangle",
        id: "vm95-temp-rect",
        x: 420,
        y: 0,
        width: 40,
        height: 40,
      });
      API.updateScene({
        elements: [...h.elements, tempRect],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      act(() => {
        h.app.actionManager.executeAction(undoAction, "api");
      });
      expect(API.getUndoStack().length).toBeGreaterThanOrEqual(1);
      expect(API.getRedoStack().length).toBeGreaterThanOrEqual(1);

      // Enable viewMode FIRST
      API.setAppState({ viewModeEnabled: true });

      const bgBefore = h.state.viewBackgroundColor;
      const countBefore = h.elements.filter((el) => !el.isDeleted).length;
      const undoLenBefore = API.getUndoStack().length;
      const redoLenBefore = API.getRedoStack().length;

      // 1. actionChangeViewBackgroundColor blocked (predicate, perform, PanelComponent)
      expect(
        h.app.actionManager.isActionEnabled(actionChangeViewBackgroundColor),
      ).toBe(false);
      expect(
        actionChangeViewBackgroundColor.PanelComponent!({
          elements: h.elements,
          appState: h.state,
          updateData: vi.fn(),
          appProps: h.app.props,
          app: h.app,
          renderAction: h.app.actionManager.renderAction,
        }),
      ).toBeNull();
      act(() => {
        h.app.actionManager.executeAction(
          actionChangeViewBackgroundColor,
          "api",
          { viewBackgroundColor: "#ff0000" },
        );
      });
      expect(h.state.viewBackgroundColor).toBe(bgBefore);

      // 2. actionClearCanvas blocked before imageCache.clear() and element deletion
      const clearCacheSpy = vi.spyOn(h.app.imageCache, "clear");
      expect(h.app.actionManager.isActionEnabled(actionClearCanvas)).toBe(
        false,
      );
      act(() => {
        h.app.actionManager.executeAction(actionClearCanvas, "api");
      });
      expect(clearCacheSpy).not.toHaveBeenCalled();
      expect(h.state.viewModeEnabled).toBe(true);
      expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(
        countBefore,
      );
      clearCacheSpy.mockRestore();

      // 3. actionPaste and App.clipboard.pasteFromClipboard blocked in viewMode
      const pasteResult = await actionPaste.perform(
        h.app.scene.getElementsIncludingDeleted(),
        h.state,
        null,
        h.app,
      );
      expect(pasteResult).toBe(false);

      h.app.focusContainer();
      await act(async () => {
        await h.app.clipboard.pasteFromClipboard(
          createPasteEvent({ types: { "text/plain": "should not paste" } }),
        );
      });
      expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(
        countBefore,
      );

      // Clicking the split toast button while in viewMode must not split pastedText
      expect(splitButton.isConnected).toBe(true);
      fireEvent.click(splitButton);
      expect(h.scene.getNonDeletedElement(pastedText.id)).not.toBeNull();
      expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(
        countBefore,
      );
      expect(h.state.splitOnPaste).toBe(false);

      // 4. Undo and Redo actions blocked in viewMode, and their PanelComponents render disabled
      act(() => {
        h.app.actionManager.executeAction(undoAction, "api");
        h.app.actionManager.executeAction(redoAction, "api");
      });
      expect(API.getUndoStack().length).toBe(undoLenBefore);
      expect(API.getRedoStack().length).toBe(redoLenBefore);
      expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(
        countBefore,
      );

      const UndoPanel = undoAction.PanelComponent!;
      const RedoPanel = redoAction.PanelComponent!;
      const undoPanelRes = rtlRender(
        <UndoPanel
          elements={h.elements}
          appState={h.state}
          updateData={vi.fn()}
          appProps={h.app.props}
          app={h.app}
          renderAction={h.app.actionManager.renderAction}
        />,
      );
      const redoPanelRes = rtlRender(
        <RedoPanel
          elements={h.elements}
          appState={h.state}
          updateData={vi.fn()}
          appProps={h.app.props}
          app={h.app}
          renderAction={h.app.actionManager.renderAction}
        />,
      );
      try {
        expect(undoPanelRes.getByTestId("button-undo")).toBeDisabled();
        expect(redoPanelRes.getByTestId("button-redo")).toBeDisabled();
      } finally {
        undoPanelRes.unmount();
        redoPanelRes.unmount();
      }

      // 5. Mid-paste viewMode toggle (during async onPaste) aborts insertion
      const onPaste = vi.fn(async () => {
        API.setAppState({ viewModeEnabled: true });
        return true;
      });
      GlobalTestState.renderResult.rerender(
        <Excalidraw handleKeyboardGlobally={true} onPaste={onPaste} />,
      );
      API.setAppState({ viewModeEnabled: false });
      h.app.focusContainer();
      const countBeforeMidPaste = h.elements.filter(
        (el) => !el.isDeleted,
      ).length;
      await act(async () => {
        await h.app.clipboard.pasteFromClipboard(
          createPasteEvent({ types: { "text/plain": "mid-paste blocked" } }),
        );
      });
      expect(onPaste).toHaveBeenCalledTimes(1);
      expect(h.state.viewModeEnabled).toBe(true);
      expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(
        countBeforeMidPaste,
      );

      // 6. Mid-paste viewMode toggle when Mermaid parsing rejects must NOT fall through to text paste or show toast
      GlobalTestState.renderResult.rerender(
        <Excalidraw handleKeyboardGlobally={true} />,
      );
      API.setAppState({ viewModeEnabled: false, toast: null });
      let rejectMermaid: ((err: Error) => void) | undefined;
      mockMermaidToExcalidraw({
        parseMermaidToExcalidraw: () =>
          new Promise((_resolve, reject) => {
            rejectMermaid = reject;
          }),
      });
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const countBeforeMermaid = h.elements.filter(
        (el) => !el.isDeleted,
      ).length;
      try {
        h.app.focusContainer();
        const mermaidPastePromise = h.app.clipboard.pasteFromClipboard(
          createPasteEvent({
            types: { "text/plain": "flowchart TD\nA --> B" },
          }),
        );
        await waitFor(() => {
          expect(rejectMermaid).toBeDefined();
        });
        API.setAppState({ viewModeEnabled: true });
        expect(h.state.viewModeEnabled).toBe(true);
        await act(async () => {
          rejectMermaid!(new Error("mermaid parse failed"));
          await mermaidPastePromise;
        });
      } finally {
        warnSpy.mockRestore();
      }
      expect(h.state.viewModeEnabled).toBe(true);
      expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(
        countBeforeMermaid,
      );
      expect(h.state.toast).toBeNull();

      // 7. Mid-read viewMode toggle when readSystemClipboard rejects must NOT overwrite viewModeEnabled or show errorMessage
      API.setAppState({ viewModeEnabled: false, errorMessage: null });
      const origClipboardDesc = Object.getOwnPropertyDescriptor(
        navigator,
        "clipboard",
      );
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      let rejectClipboardRead: ((err: Error) => void) | undefined;
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          read: vi.fn(
            () =>
              new Promise((_resolve, reject) => {
                rejectClipboardRead = reject;
              }),
          ),
        },
      });
      try {
        const preAwaitState = h.state;
        const pastePromise = actionPaste.perform(
          h.app.scene.getElementsIncludingDeleted(),
          preAwaitState,
          null,
          h.app,
        );
        await waitFor(() => {
          expect(rejectClipboardRead).toBeDefined();
        });
        API.setAppState({ viewModeEnabled: true });
        expect(h.state.viewModeEnabled).toBe(true);
        rejectClipboardRead!(new Error("clipboard read failed"));
        const rejectedPasteResult = await pastePromise;
        expect(rejectedPasteResult).toBe(false);
        expect(h.state.viewModeEnabled).toBe(true);
        expect(h.state.errorMessage).toBeNull();

        // Also verify via actionManager.executeAction (end-to-end syncActionResult path)
        rejectClipboardRead = undefined;
        API.setAppState({ viewModeEnabled: false, errorMessage: null });
        const execPromise = h.app.actionManager.executeAction(
          actionPaste,
          "api",
        );
        await waitFor(() => {
          expect(rejectClipboardRead).toBeDefined();
        });
        API.setAppState({ viewModeEnabled: true });
        expect(h.state.viewModeEnabled).toBe(true);
        await act(async () => {
          rejectClipboardRead!(new Error("clipboard read failed"));
          await execPromise;
        });
        expect(h.state.viewModeEnabled).toBe(true);
        expect(h.state.errorMessage).toBeNull();
      } finally {
        errorSpy.mockRestore();
        if (origClipboardDesc) {
          Object.defineProperty(navigator, "clipboard", origClipboardDesc);
        } else {
          Reflect.deleteProperty(navigator, "clipboard");
        }
      }
    } finally {
      Object.assign(h.app.ownerDocument, {
        elementFromPoint: origElementFromPoint,
      });
    }
  });

  it("blocks insertImages and handleAppOnDrop in viewModeEnabled and cleans up placeholders on mid-flight viewMode toggle (#98)", async () => {
    const createPngFile = (name: string) =>
      new File([new Uint8Array([137, 80, 78, 71])], name, {
        type: MIME_TYPES.png,
      });

    // 1. Direct insertImages in viewModeEnabled: true is a complete no-op
    const generateIdMock = vi.fn(async () => "vm98-should-not-run" as FileId);
    await render(
      <Excalidraw
        handleKeyboardGlobally={true}
        generateIdForFile={generateIdMock}
      />,
    );
    await waitFor(() => expect(h.state.width).toBe(200));

    const existingRect = API.createElement({
      type: "rectangle",
      id: "vm98-base-rect",
      x: 10,
      y: 10,
      width: 60,
      height: 40,
    });
    API.updateScene({
      elements: [existingRect],
      appState: { viewModeEnabled: true, errorMessage: null },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    const undoBeforeSync = API.getUndoStack().length;

    await act(async () => {
      await h.app.insertImages([createPngFile("blocked.png")], 80, 80);
    });
    expect(generateIdMock).not.toHaveBeenCalled();
    expect(h.elements).toHaveLength(1);
    expect(h.app.scene.getElementsIncludingDeleted()).toHaveLength(1);
    expect(h.state.errorMessage).toBeNull();
    expect(API.getUndoStack().length).toBe(undoBeforeSync);

    // 2. Mid-flight viewMode toggle while initializeImage is pending (resolve path)
    let resolveFileId: ((id: FileId) => void) | undefined;
    const deferredResolveGen = vi.fn(
      () =>
        new Promise<FileId>((resolve) => {
          resolveFileId = resolve;
        }),
    );
    await render(
      <Excalidraw
        handleKeyboardGlobally={true}
        generateIdForFile={deferredResolveGen}
      />,
    );
    await waitFor(() => expect(h.state.width).toBe(200));
    API.updateScene({
      elements: [existingRect],
      appState: { viewModeEnabled: false, errorMessage: null },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    const undoBeforeAsyncResolve = API.getUndoStack().length;

    let resolveInsertPromise: Promise<void> | undefined;
    act(() => {
      resolveInsertPromise = h.app.insertImages(
        [createPngFile("mid-resolve.png")],
        100,
        100,
      );
    });
    await waitFor(() => {
      expect(resolveFileId).toBeDefined();
    });
    // Placeholder exists while still in edit mode
    expect(h.elements.length).toBeGreaterThan(1);

    // Flip to viewModeEnabled: true before initializeImage settles
    API.setAppState({ viewModeEnabled: true });
    expect(h.state.viewModeEnabled).toBe(true);

    await act(async () => {
      resolveFileId!("vm98-mid-resolve" as FileId);
      await resolveInsertPromise;
    });

    expect(h.state.viewModeEnabled).toBe(true);
    expect(h.elements).toHaveLength(1);
    expect(h.app.scene.getElementsIncludingDeleted()).toHaveLength(1);
    expect(h.elements[0].id).toBe(existingRect.id);
    expect(h.state.errorMessage).toBeNull();
    expect(Object.keys(h.app.files)).toHaveLength(0);
    expect(API.getUndoStack().length).toBe(undoBeforeAsyncResolve);

    // 3. Mid-flight viewMode toggle while initializeImage rejects -> cleans up placeholder & suppresses errorMessage
    let rejectFileId: ((err: Error) => void) | undefined;
    const deferredRejectGen = vi.fn(
      () =>
        new Promise<FileId>((_resolve, reject) => {
          rejectFileId = reject;
        }),
    );
    await render(
      <Excalidraw
        handleKeyboardGlobally={true}
        generateIdForFile={deferredRejectGen}
      />,
    );
    await waitFor(() => expect(h.state.width).toBe(200));
    API.updateScene({
      elements: [existingRect],
      appState: { viewModeEnabled: false, errorMessage: null },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    const undoBeforeAsyncReject = API.getUndoStack().length;

    let rejectInsertPromise: Promise<void> | undefined;
    act(() => {
      rejectInsertPromise = h.app.insertImages(
        [createPngFile("mid-reject.png")],
        100,
        100,
      );
    });
    await waitFor(() => {
      expect(rejectFileId).toBeDefined();
    });
    API.setAppState({ viewModeEnabled: true });
    await act(async () => {
      rejectFileId!(new Error("simulated decode error"));
      await rejectInsertPromise;
    });

    expect(h.state.viewModeEnabled).toBe(true);
    expect(h.elements).toHaveLength(1);
    expect(h.app.scene.getElementsIncludingDeleted()).toHaveLength(1);
    expect(h.state.errorMessage).toBeNull();
    expect(API.getUndoStack().length).toBe(undoBeforeAsyncReject);

    // 4. Mid-flight viewMode toggle during handleAppOnDrop (async parseDataTransferEvent -> text embeddable URL)
    API.setAppState({ viewModeEnabled: false, errorMessage: null });
    const undoBeforeDrop = API.getUndoStack().length;
    let resolveDropString: ((val: string) => void) | undefined;
    const containerEl = queryContainer(".excalidraw")!;
    expect(containerEl).not.toBeNull();

    const dropDataTransfer = {
      files: [],
      types: [MIME_TYPES.text],
      items: [
        {
          kind: "string",
          type: MIME_TYPES.text,
          getAsString: (cb: (val: string) => void) => {
            resolveDropString = cb;
          },
        },
      ],
      getData: () => "",
    };
    fireEvent.drop(containerEl, {
      clientX: 100,
      clientY: 100,
      dataTransfer: dropDataTransfer,
    });
    await waitFor(() => {
      expect(resolveDropString).toBeDefined();
    });
    API.setAppState({ viewModeEnabled: true });
    await act(async () => {
      resolveDropString!("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(h.state.viewModeEnabled).toBe(true);
    expect(h.elements).toHaveLength(1);
    expect(h.app.scene.getElementsIncludingDeleted()).toHaveLength(1);
    expect(h.state.errorMessage).toBeNull();
    expect(API.getUndoStack().length).toBe(undoBeforeDrop);

    // 5. Mid-flight viewMode toggle during handleAppOnDrop -> loadFileToCanvas (.excalidraw drop)
    //    must NOT replace the scene, show scene-replaced toast, set errorMessage, or pollute Undo
    API.setAppState({
      viewModeEnabled: false,
      errorMessage: null,
      toast: null,
    });
    const undoBeforeSceneDrop = API.getUndoStack().length;
    const droppedRect = API.createElement({
      type: "rectangle",
      id: "vm98-dropped-rect",
      x: 20,
      y: 20,
      width: 90,
      height: 50,
    });
    const excalidrawFile = new File(
      [
        JSON.stringify({
          type: "excalidraw",
          version: 2,
          elements: [droppedRect],
          appState: {},
        }),
      ],
      "dropped.excalidraw",
      { type: MIME_TYPES.excalidraw },
    );

    const origReadAsText = FileReader.prototype.readAsText;
    let resumeFileRead: (() => void) | undefined;
    const readAsTextSpy = vi
      .spyOn(FileReader.prototype, "readAsText")
      .mockImplementation(function (
        this: FileReader,
        blob: Blob,
        encoding?: string,
      ) {
        resumeFileRead = () => {
          origReadAsText.call(this, blob, encoding);
        };
      });

    try {
      const sceneDropDataTransfer = {
        files: [excalidrawFile],
        types: ["Files"],
        items: [
          {
            kind: "file",
            type: MIME_TYPES.excalidraw,
            getAsFile: () => excalidrawFile,
          },
        ],
        getData: () => "",
      };
      fireEvent.drop(containerEl, {
        clientX: 100,
        clientY: 100,
        dataTransfer: sceneDropDataTransfer,
      });
      await waitFor(() => {
        expect(resumeFileRead).toBeDefined();
      });

      // Flip to viewModeEnabled: true while loadFileToCanvas is awaiting FileReader
      API.setAppState({ viewModeEnabled: true });
      expect(h.state.viewModeEnabled).toBe(true);

      await act(async () => {
        resumeFileRead!();
        await new Promise((resolve) => setTimeout(resolve, 50));
      });

      expect(h.state.viewModeEnabled).toBe(true);
      expect(h.elements).toHaveLength(1);
      expect(h.elements[0].id).toBe(existingRect.id);
      expect(h.state.toast).toBeNull();
      expect(h.state.errorMessage).toBeNull();
      expect(API.getUndoStack().length).toBe(undoBeforeSceneDrop);
    } finally {
      readAsTextSpy.mockRestore();
    }
  });
});
