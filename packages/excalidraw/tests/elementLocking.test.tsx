import {
  ARROW_TYPE,
  CODES,
  FONT_FAMILY,
  FONT_SIZES,
  KEYS,
  VERTICAL_ALIGN,
  arrayToMap,
  isDarwin,
} from "@excalidraw/common";
import {
  CaptureUpdateAction,
  LinearElementEditor,
  alignElements,
  distributeElements,
  isArrowElement,
  isElbowArrow,
  isFrameLikeElement,
  isImageElement,
  isLineElement,
  isLinearElement,
  isMagicFrameElement,
  isTextElement,
  relayoutStickyNotes,
  showSelectedShapeActions,
  syncInvalidIndices,
  syncStickyNoteInk,
} from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";
import { vi } from "vitest";

import type { GlobalPoint, LocalPoint } from "@excalidraw/math";
import type {
  ExcalidrawArrowElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawImageElement,
  FileId,
} from "@excalidraw/element/types";

import {
  actionAlignBottom,
  actionAlignHorizontallyCentered,
  actionAlignLeft,
  actionAlignRight,
  actionAlignTop,
  actionAlignVerticallyCentered,
  actionBindText,
  actionBringForward,
  actionBringToFront,
  actionCopy,
  actionCopyStyles,
  actionCut,
  actionDeleteSelected,
  actionDuplicateSelection,
  actionFlipHorizontal,
  actionFlipVertical,
  actionGroup,
  actionPasteStyles,
  actionSelectAll,
  actionSendBackward,
  actionSendToBack,
  actionToggleWrap,
  actionUnbindText,
  actionUngroup,
  distributeHorizontally,
  distributeVertically,
} from "../actions";
import { actionWrapTextInContainer } from "../actions/actionBoundText";
import { actionToggleCropEditor } from "../actions/actionCropEditor";
import { actionLinkToElement } from "../actions/actionElementLink";
import {
  actionRemoveAllElementsFromFrame,
  actionSelectAllElementsInFrame,
  actionWrapSelectionInFrame,
  canWrapElementsInFrame,
  getFrameToUnwrap,
  unwrapFrame,
} from "../actions/actionFrame";
import {
  actionToggleLinearEditor,
  actionTogglePolygon,
} from "../actions/actionLinearEditor";
import { actionLink } from "../actions/actionLink";
import { createPasteEvent } from "../clipboard";
import {
  actionChangeArrowType,
  actionChangeArrowhead,
  actionChangeBackgroundColor,
  actionChangeFillStyle,
  actionChangeFontFamily,
  actionChangeFontSize,
  actionChangeOpacity,
  actionChangeRoundness,
  actionChangeSloppiness,
  actionChangeStrokeColor,
  actionChangeStrokeStyle,
  actionChangeStrokeWidth,
  actionChangeTextAlign,
  actionChangeVerticalAlign,
  actionDecreaseFontSize,
  actionIncreaseFontSize,
  getFormValue,
} from "../actions/actionProperties";
import { actionTextAutoResize } from "../actions/actionTextAutoResize";
import { actionToggleShapeSwitch } from "../actions/actionToggleShapeSwitch";
import {
  convertElementTypePopupAtom,
  convertElementTypes,
} from "../components/ConvertElementTypePopup";
import { getShapeActionPredicates } from "../components/shapeActionPredicates";
import { editorJotaiStore } from "../editor-jotai";
import { t } from "../i18n";
import { CommandPalette, Excalidraw } from "../index";

import { API } from "../tests/helpers/api";
import { Keyboard, Pointer, UI } from "../tests/helpers/ui";
import {
  GlobalTestState,
  act,
  fireEvent,
  render,
  unmountComponent,
  waitFor,
} from "../tests/test-utils";

import { getTextEditor } from "./queries/dom";

unmountComponent();

const mouse = new Pointer("mouse");
const h = window.h;

describe("element locking", () => {
  beforeEach(async () => {
    await render(<Excalidraw handleKeyboardGlobally={true} />);
    API.setElements([]);
  });

  it("click-selecting a locked element is disabled", () => {
    const lockedRectangle = API.createElement({
      type: "rectangle",
      width: 100,
      backgroundColor: "red",
      fillStyle: "solid",
      locked: true,
    });

    API.setElements([lockedRectangle]);

    mouse.clickAt(50, 50);
    expect(API.getSelectedElements().length).toBe(0);
  });

  it("box-selecting a locked element is disabled", () => {
    const lockedRectangle = API.createElement({
      type: "rectangle",
      width: 100,
      backgroundColor: "red",
      fillStyle: "solid",
      locked: true,
      x: 100,
      y: 100,
    });

    API.setElements([lockedRectangle]);

    mouse.downAt(50, 50);
    mouse.moveTo(250, 250);
    mouse.upAt(250, 250);
    expect(API.getSelectedElements().length).toBe(0);
  });

  it("dragging a locked element is disabled", () => {
    const lockedRectangle = API.createElement({
      type: "rectangle",
      width: 100,
      backgroundColor: "red",
      fillStyle: "solid",
      locked: true,
    });

    API.setElements([lockedRectangle]);

    mouse.downAt(50, 50);
    mouse.moveTo(100, 100);
    mouse.upAt(100, 100);
    expect(lockedRectangle).toEqual(expect.objectContaining({ x: 0, y: 0 }));
  });

  it("dragging element that's below a locked element", () => {
    const rectangle = API.createElement({
      type: "rectangle",
      width: 100,
      backgroundColor: "red",
      fillStyle: "solid",
    });
    const lockedRectangle = API.createElement({
      type: "rectangle",
      width: 100,
      backgroundColor: "red",
      fillStyle: "solid",
      locked: true,
    });

    API.setElements([rectangle, lockedRectangle]);

    mouse.downAt(50, 50);
    mouse.moveTo(100, 100);
    mouse.upAt(100, 100);
    expect(lockedRectangle).toEqual(expect.objectContaining({ x: 0, y: 0 }));
    expect(rectangle).toEqual(expect.objectContaining({ x: 0, y: 0 }));

    // once selected, the locked element above should be ignored
    API.setSelectedElements([rectangle]);
    mouse.downAt(50, 50);
    mouse.moveTo(100, 100);
    mouse.upAt(100, 100);
    expect(lockedRectangle).toEqual(expect.objectContaining({ x: 0, y: 0 }));
    expect(rectangle).toEqual(expect.objectContaining({ x: 50, y: 50 }));
    expect(API.getSelectedElements().length).toBe(1);
    expect(API.getSelectedElement().id).toBe(rectangle.id);
  });

  it("selectAll shouldn't select locked elements", () => {
    API.setElements([
      API.createElement({ type: "rectangle" }),
      API.createElement({ type: "rectangle", locked: true }),
    ]);
    API.executeAction(actionSelectAll);
    expect(API.getSelectedElements().length).toBe(1);
  });

  it("clicking on a locked element should not select the unlocked element beneath it", () => {
    const rectangle = API.createElement({
      type: "rectangle",
      width: 100,
      backgroundColor: "red",
      fillStyle: "solid",
    });
    const lockedRectangle = API.createElement({
      type: "rectangle",
      width: 100,
      backgroundColor: "red",
      fillStyle: "solid",
      locked: true,
    });

    API.setElements([rectangle, lockedRectangle]);
    expect(API.getSelectedElements().length).toBe(0);
    mouse.clickAt(50, 50);
    expect(API.getSelectedElements().length).toBe(0);
    expect(h.state.activeLockedId).toBe(lockedRectangle.id);
  });

  it("right-clicking on a locked element should select it & open its contextMenu", () => {
    const rectangle = API.createElement({
      type: "rectangle",
      width: 100,
      backgroundColor: "red",
      fillStyle: "solid",
    });
    const lockedRectangle = API.createElement({
      type: "rectangle",
      width: 100,
      backgroundColor: "red",
      fillStyle: "solid",
      locked: true,
    });

    API.setElements([rectangle, lockedRectangle]);
    expect(API.getSelectedElements().length).toBe(0);
    mouse.rightClickAt(50, 50);
    expect(API.getSelectedElements().length).toBe(1);
    expect(API.getSelectedElement().id).toBe(lockedRectangle.id);

    const contextMenu = UI.queryContextMenu();
    expect(contextMenu).not.toBeNull();
    expect(
      contextMenu?.querySelector(
        `li[data-testid="toggleElementLock"] .context-menu-item__label`,
      ),
    ).toHaveTextContent(t("labels.elementLock.unlock"));
  });

  it("right-clicking on element covered by locked element should ignore the locked element", () => {
    const rectangle = API.createElement({
      type: "rectangle",
      width: 100,
      backgroundColor: "red",
      fillStyle: "solid",
    });
    const lockedRectangle = API.createElement({
      type: "rectangle",
      width: 100,
      backgroundColor: "red",
      fillStyle: "solid",
      locked: true,
    });

    API.setElements([rectangle, lockedRectangle]);
    API.setSelectedElements([rectangle]);
    expect(API.getSelectedElements().length).toBe(1);
    expect(API.getSelectedElement().id).toBe(rectangle.id);
    mouse.rightClickAt(50, 50);
    expect(API.getSelectedElements().length).toBe(1);
    expect(API.getSelectedElement().id).toBe(rectangle.id);

    const contextMenu = UI.queryContextMenu();
    expect(contextMenu).not.toBeNull();
  });

  it("selecting a group selects all elements including locked ones", () => {
    const rectangle = API.createElement({
      type: "rectangle",
      width: 100,
      backgroundColor: "red",
      fillStyle: "solid",
      groupIds: ["g1"],
    });
    const lockedRectangle = API.createElement({
      type: "rectangle",
      width: 100,
      backgroundColor: "red",
      fillStyle: "solid",
      locked: true,
      groupIds: ["g1"],
      x: 200,
      y: 200,
    });

    API.setElements([rectangle, lockedRectangle]);

    mouse.clickAt(250, 250);
    expect(API.getSelectedElements().length).toBe(0);

    mouse.clickAt(50, 50);
    expect(API.getSelectedElements().length).toBe(2);
  });

  it("should ignore locked text element in center of container on ENTER", () => {
    const container = API.createElement({
      type: "rectangle",
      width: 100,
    });
    const textSize = 20;
    const text = API.createElement({
      type: "text",
      text: "ola",
      x: container.width / 2 - textSize / 2,
      y: container.height / 2 - textSize / 2,
      width: textSize,
      height: textSize,
      containerId: container.id,
      locked: true,
    });
    API.setElements([container, text]);
    API.setSelectedElements([container]);
    Keyboard.keyPress(KEYS.ENTER);
    expect(h.state.editingTextElement?.id).not.toBe(text.id);
    expect(h.state.editingTextElement?.id).toBe(h.elements[1].id);
  });

  it("should ignore locked text under cursor when clicked with text tool", async () => {
    const text = API.createElement({
      type: "text",
      text: "ola",
      x: 60,
      y: 0,
      width: 100,
      height: 100,
      locked: true,
    });
    API.setElements([text]);
    UI.clickTool("text");
    mouse.clickAt(text.x + 50, text.y + 50);
    const editor = await getTextEditor();
    expect(editor).not.toBe(null);
    expect(h.state.editingTextElement?.id).not.toBe(text.id);
    expect(h.elements.length).toBe(2);
    expect(h.state.editingTextElement?.id).toBe(h.elements[1].id);
  });

  it("should ignore text under cursor when double-clicked with selection tool", async () => {
    const text = API.createElement({
      type: "text",
      text: "ola",
      x: 60,
      y: 0,
      width: 100,
      height: 100,
      locked: true,
    });
    API.setElements([text]);
    UI.clickTool("selection");
    mouse.doubleClickAt(text.x + 50, text.y + 50);
    const editor = await getTextEditor();
    expect(editor).not.toBe(null);
    expect(h.state.editingTextElement?.id).not.toBe(text.id);
    expect(h.elements.length).toBe(2);
    expect(h.state.editingTextElement?.id).toBe(h.elements[1].id);
  });

  it("locking should include bound text", () => {
    const container = API.createElement({
      type: "rectangle",
      width: 100,
    });
    const textSize = 20;
    const text = API.createElement({
      type: "text",
      text: "ola",
      x: container.width / 2 - textSize / 2,
      y: container.height / 2 - textSize / 2,
      width: textSize,
      height: textSize,
      containerId: container.id,
    });
    h.app.scene.mutateElement(container, {
      boundElements: [{ id: text.id, type: "text" }],
    });

    API.setElements([container, text]);

    UI.clickTool("selection");
    mouse.clickAt(container.x + 10, container.y + 10);
    Keyboard.withModifierKeys({ ctrl: true, shift: true }, () => {
      Keyboard.keyPress(KEYS.L);
    });

    expect(h.elements).toEqual([
      expect.objectContaining({
        id: container.id,
        locked: true,
      }),
      expect.objectContaining({
        id: text.id,
        locked: true,
      }),
    ]);
  });

  it("bound text shouldn't be editable via double-click", async () => {
    const container = API.createElement({
      type: "rectangle",
      width: 100,
      locked: true,
    });
    const textSize = 20;
    const text = API.createElement({
      type: "text",
      text: "ola",
      x: container.width / 2 - textSize / 2,
      y: container.height / 2 - textSize / 2,
      width: textSize,
      height: textSize,
      containerId: container.id,
      locked: true,
    });
    h.app.scene.mutateElement(container, {
      boundElements: [{ id: text.id, type: "text" }],
    });
    API.setElements([container, text]);

    UI.clickTool("selection");
    mouse.doubleClickAt(container.width / 2, container.height / 2);

    const editor = await getTextEditor();
    expect(editor).not.toBe(null);
    expect(h.state.editingTextElement?.id).not.toBe(text.id);
    expect(h.elements.length).toBe(3);
    expect(h.state.editingTextElement?.id).toBe(h.elements[2].id);
  });

  it("bound text shouldn't be editable via text tool", async () => {
    const container = API.createElement({
      type: "rectangle",
      width: 100,
      locked: true,
    });
    const textSize = 20;
    const text = API.createElement({
      type: "text",
      text: "ola",
      x: container.width / 2 - textSize / 2,
      y: container.height / 2 - textSize / 2,
      width: textSize,
      height: textSize,
      containerId: container.id,
      locked: true,
    });
    h.app.scene.mutateElement(container, {
      boundElements: [{ id: text.id, type: "text" }],
    });
    API.setElements([container, text]);

    UI.clickTool("text");
    mouse.clickAt(container.width / 2, container.height / 2);

    const editor = await getTextEditor();
    expect(editor).not.toBe(null);
    expect(h.state.editingTextElement?.id).not.toBe(text.id);
    expect(h.elements.length).toBe(3);
    expect(h.state.editingTextElement?.id).toBe(h.elements[2].id);
  });

  describe("locked element destructive action hardening (#91a)", () => {
    const createMockClipboardEvent = () => {
      const data = new Map<string, string>();
      const setData = vi.fn((type: string, value: string) => {
        data.set(type, value);
      });
      const event = {
        clipboardData: {
          setData,
          getData: (type: string) => data.get(type) ?? "",
        },
      } as unknown as ClipboardEvent;
      return { event, setData };
    };

    const getAllToFrontModifiers = () =>
      isDarwin ? { ctrl: true, alt: true } : { ctrl: true, shift: true };

    it("right-clicking a locked element hides Cut, Flip H/V, Z-index, and Delete with no trailing separator, while keeping Unlock and Copy", () => {
      const lockedRect = API.createElement({
        type: "rectangle",
        id: "locked-ctx-rect",
        x: 20,
        y: 20,
        width: 100,
        height: 100,
        backgroundColor: "red",
        fillStyle: "solid",
        locked: true,
      });

      API.setElements([lockedRect]);
      mouse.rightClickAt(60, 60);

      const contextMenu = UI.queryContextMenu();
      expect(contextMenu).not.toBeNull();

      const hiddenActions = [
        "cut",
        "flipHorizontal",
        "flipVertical",
        "sendBackward",
        "bringForward",
        "sendToBack",
        "bringToFront",
        "deleteSelectedElements",
      ];
      for (const actionName of hiddenActions) {
        expect(
          contextMenu?.querySelector(`li[data-testid="${actionName}"]`),
        ).toBeNull();
      }

      expect(
        contextMenu?.querySelector(`li[data-testid="toggleElementLock"]`),
      ).not.toBeNull();
      expect(
        contextMenu?.querySelector(`li[data-testid="copy"]`),
      ).not.toBeNull();

      // No trailing <hr> separator at the bottom of the context menu
      expect(contextMenu?.lastElementChild?.tagName).not.toBe("HR");
    });

    it("blocks Delete, Cut (without touching clipboard), Flip H/V, Z-index, and Arrow nudge on a right-clicked locked element with 0 version bump and 0 Undo pollution", async () => {
      const bottomRect = API.createElement({
        type: "rectangle",
        id: "bottom-unlocked",
        x: 200,
        y: 20,
        width: 80,
        height: 80,
      });
      const lockedRect = API.createElement({
        type: "rectangle",
        id: "middle-locked",
        x: 20,
        y: 20,
        width: 100,
        height: 100,
        backgroundColor: "red",
        fillStyle: "solid",
        locked: true,
      });
      const topRect = API.createElement({
        type: "rectangle",
        id: "top-unlocked",
        x: 320,
        y: 20,
        width: 80,
        height: 80,
      });

      API.updateScene({
        elements: [bottomRect, lockedRect, topRect],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      mouse.rightClickAt(60, 60);
      expect(API.getSelectedElement().id).toBe(lockedRect.id);

      const beforeOrder = h.elements.map((el) => el.id);
      const beforeVersions = new Map(
        h.elements.map((el) => [el.id, el.version]),
      );
      const undoLenBefore = API.getUndoStack().length;
      const copyPerformSpy = vi.spyOn(actionCopy, "perform");

      try {
        // Delete via keyboard & action
        Keyboard.keyPress(KEYS.DELETE);
        Keyboard.keyPress(KEYS.BACKSPACE);
        API.executeAction(actionDeleteSelected);

        // Cut via keyboard & action (must not call copy / overwrite clipboard)
        Keyboard.withModifierKeys({ ctrl: true }, () => {
          Keyboard.keyPress(KEYS.X);
        });
        const { event: cutEvent, setData } = createMockClipboardEvent();
        act(() => {
          h.app.actionManager.executeAction(actionCut, "keyboard", cutEvent);
        });
        expect(setData).not.toHaveBeenCalled();
        expect(copyPerformSpy).not.toHaveBeenCalled();

        // Flip H/V via shortcuts & actions
        Keyboard.withModifierKeys({ shift: true }, () => {
          Keyboard.codePress(CODES.H);
          Keyboard.codePress(CODES.V);
        });
        API.executeAction(actionFlipHorizontal);
        API.executeAction(actionFlipVertical);

        // Z-index via all 4 shortcuts & actions
        Keyboard.withModifierKeys({ ctrl: true }, () => {
          Keyboard.codePress(CODES.BRACKET_LEFT);
          Keyboard.codePress(CODES.BRACKET_RIGHT);
        });
        Keyboard.withModifierKeys(getAllToFrontModifiers(), () => {
          Keyboard.codePress(CODES.BRACKET_LEFT);
          Keyboard.codePress(CODES.BRACKET_RIGHT);
        });
        API.executeAction(actionSendBackward);
        API.executeAction(actionBringForward);
        API.executeAction(actionSendToBack);
        API.executeAction(actionBringToFront);

        // Arrow-key nudge (all 4 directions + shift)
        Keyboard.keyPress(KEYS.ARROW_RIGHT);
        Keyboard.keyPress(KEYS.ARROW_DOWN);
        Keyboard.withModifierKeys({ shift: true }, () => {
          Keyboard.keyPress(KEYS.ARROW_LEFT);
          Keyboard.keyPress(KEYS.ARROW_UP);
        });

        const liveLocked = h.scene.getNonDeletedElement(lockedRect.id)!;
        expect(liveLocked.isDeleted).toBe(false);
        expect(liveLocked.x).toBe(20);
        expect(liveLocked.y).toBe(20);
        expect(h.elements.map((el) => el.id)).toEqual(beforeOrder);
        for (const el of h.elements) {
          expect(el.version).toBe(beforeVersions.get(el.id));
        }
        expect(API.getUndoStack().length).toBe(undoLenBefore);

        // Read-only copy remains allowed on locked elements
        const { event: copyEvent, setData: copySetData } =
          createMockClipboardEvent();
        await act(async () => {
          h.app.actionManager.executeAction(actionCopy, "keyboard", copyEvent);
          await Promise.resolve();
        });
        expect(copySetData).toHaveBeenCalled();
      } finally {
        copyPerformSpy.mockRestore();
      }
    });

    it("blocks Delete, Cut, Flip, Z-index, and Arrow nudge on a locked frame with children", () => {
      const otherRect = API.createElement({
        type: "rectangle",
        id: "other-rect",
        x: 400,
        y: 20,
        width: 80,
        height: 80,
      });
      const lockedFrame = API.createElement({
        type: "frame",
        id: "locked-frame",
        x: 20,
        y: 20,
        width: 240,
        height: 180,
        locked: true,
      });
      const lockedChild = API.createElement({
        type: "rectangle",
        id: "locked-frame-child",
        x: 50,
        y: 50,
        width: 100,
        height: 80,
        backgroundColor: "blue",
        fillStyle: "solid",
        frameId: lockedFrame.id,
        locked: true,
      });

      API.updateScene({
        elements: [otherRect, lockedChild, lockedFrame],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      mouse.rightClickAt(80, 80);
      expect(API.getSelectedElement().id).toBe(lockedFrame.id);

      const contextMenu = UI.queryContextMenu();
      expect(contextMenu).not.toBeNull();
      expect(contextMenu?.querySelector(`li[data-testid="cut"]`)).toBeNull();
      expect(
        contextMenu?.querySelector(`li[data-testid="deleteSelectedElements"]`),
      ).toBeNull();
      expect(contextMenu?.lastElementChild?.tagName).not.toBe("HR");

      const beforeOrder = h.elements.map((el) => el.id);
      const beforeVersions = new Map(
        h.elements.map((el) => [el.id, el.version]),
      );
      const undoLenBefore = API.getUndoStack().length;
      const copyPerformSpy = vi.spyOn(actionCopy, "perform");

      try {
        Keyboard.keyPress(KEYS.DELETE);
        API.executeAction(actionDeleteSelected);
        const { event: cutEvent, setData } = createMockClipboardEvent();
        act(() => {
          h.app.actionManager.executeAction(actionCut, "keyboard", cutEvent);
        });
        expect(setData).not.toHaveBeenCalled();
        expect(copyPerformSpy).not.toHaveBeenCalled();

        API.executeAction(actionFlipHorizontal);
        API.executeAction(actionFlipVertical);
        API.executeAction(actionSendBackward);
        API.executeAction(actionBringForward);
        API.executeAction(actionSendToBack);
        API.executeAction(actionBringToFront);
        Keyboard.keyPress(KEYS.ARROW_RIGHT);

        const liveFrame = h.scene.getNonDeletedElement(lockedFrame.id)!;
        const liveChild = h.scene.getNonDeletedElement(lockedChild.id)!;
        expect(liveFrame.isDeleted).toBe(false);
        expect(liveFrame.x).toBe(20);
        expect(liveChild.isDeleted).toBe(false);
        expect(liveChild.x).toBe(50);
        expect(liveChild.frameId).toBe(lockedFrame.id);
        expect(h.elements.map((el) => el.id)).toEqual(beforeOrder);
        for (const el of h.elements) {
          expect(el.version).toBe(beforeVersions.get(el.id));
        }
        expect(API.getUndoStack().length).toBe(undoLenBefore);
      } finally {
        copyPerformSpy.mockRestore();
      }
    });

    it("handles mixed group [unlocked, locked]: blocks Cut/Flip/Z-index/Arrow nudge, hides them in context menu, and Delete removes only unlocked element", () => {
      const otherRect = API.createElement({
        type: "rectangle",
        id: "mixed-grp-other",
        x: 420,
        y: 20,
        width: 80,
        height: 80,
      });
      const unlockedRect = API.createElement({
        type: "rectangle",
        id: "mixed-grp-unlocked",
        x: 20,
        y: 20,
        width: 100,
        height: 100,
        backgroundColor: "green",
        fillStyle: "solid",
        groupIds: ["g-mixed"],
      });
      const lockedRect = API.createElement({
        type: "rectangle",
        id: "mixed-grp-locked",
        x: 160,
        y: 20,
        width: 100,
        height: 100,
        backgroundColor: "red",
        fillStyle: "solid",
        groupIds: ["g-mixed"],
        locked: true,
      });

      API.updateScene({
        elements: [otherRect, unlockedRect, lockedRect],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      // Clicking the unlocked member selects the entire group [unlockedRect, lockedRect]
      mouse.clickAt(60, 60);
      expect(API.getSelectedElements().length).toBe(2);

      // Context menu hides Cut, Flip, Z-index, but keeps Delete
      mouse.rightClickAt(60, 60);
      const contextMenu = UI.queryContextMenu();
      expect(contextMenu).not.toBeNull();
      expect(contextMenu?.querySelector(`li[data-testid="cut"]`)).toBeNull();
      expect(
        contextMenu?.querySelector(`li[data-testid="flipHorizontal"]`),
      ).toBeNull();
      expect(
        contextMenu?.querySelector(`li[data-testid="flipVertical"]`),
      ).toBeNull();
      expect(
        contextMenu?.querySelector(`li[data-testid="sendBackward"]`),
      ).toBeNull();
      expect(
        contextMenu?.querySelector(`li[data-testid="deleteSelectedElements"]`),
      ).not.toBeNull();

      const beforeOrder = h.elements.map((el) => el.id);
      const beforeVersions = new Map(
        h.elements.map((el) => [el.id, el.version]),
      );
      const undoLenBefore = API.getUndoStack().length;
      const copyPerformSpy = vi.spyOn(actionCopy, "perform");

      try {
        // Cut, Flip, Z-index, Arrow nudge are blocked on mixed group
        const { event: cutEvent, setData } = createMockClipboardEvent();
        act(() => {
          h.app.actionManager.executeAction(actionCut, "keyboard", cutEvent);
        });
        expect(setData).not.toHaveBeenCalled();
        expect(copyPerformSpy).not.toHaveBeenCalled();

        API.executeAction(actionFlipHorizontal);
        API.executeAction(actionFlipVertical);
        API.executeAction(actionSendBackward);
        API.executeAction(actionBringForward);
        API.executeAction(actionSendToBack);
        API.executeAction(actionBringToFront);
        Keyboard.keyPress(KEYS.ARROW_RIGHT);

        expect(h.elements.map((el) => el.id)).toEqual(beforeOrder);
        expect(h.scene.getNonDeletedElement(unlockedRect.id)!.x).toBe(20);
        expect(h.scene.getNonDeletedElement(lockedRect.id)!.x).toBe(160);
        for (const el of h.elements) {
          expect(el.version).toBe(beforeVersions.get(el.id));
        }
        expect(API.getUndoStack().length).toBe(undoLenBefore);
      } finally {
        copyPerformSpy.mockRestore();
      }

      // Delete deletes only unlockedRect and leaves lockedRect alive & unselected
      Keyboard.keyPress(KEYS.DELETE);
      expect(API.getElement(unlockedRect).isDeleted).toBe(true);
      expect(API.getElement(lockedRect).isDeleted).toBe(false);
      expect(h.state.selectedElementIds[lockedRect.id]).toBeUndefined();
      expect(API.getSelectedElements().length).toBe(0);
    });

    it("deleting an unlocked sibling while editing a mixed group never auto-selects the locked sibling", () => {
      const unlockedRect = API.createElement({
        type: "rectangle",
        id: "edit-grp-unlocked",
        x: 20,
        y: 20,
        width: 100,
        height: 100,
        groupIds: ["g-edit-mixed"],
      });
      const lockedRect = API.createElement({
        type: "rectangle",
        id: "edit-grp-locked",
        x: 160,
        y: 20,
        width: 100,
        height: 100,
        groupIds: ["g-edit-mixed"],
        locked: true,
      });

      API.setElements([unlockedRect, lockedRect]);
      API.setSelectedElements([unlockedRect], "g-edit-mixed");

      API.executeAction(actionDeleteSelected);

      expect(API.getElement(unlockedRect).isDeleted).toBe(true);
      expect(API.getElement(lockedRect).isDeleted).toBe(false);
      expect(h.state.selectedElementIds[lockedRect.id]).toBeUndefined();
      expect(h.state.editingGroupId).toBeNull();
    });

    it("handles unlocked frame containing a locked child: blocks Cut/Flip/Z-index/Arrow nudge, and Delete removes frame, clears locked child frameId, and keeps locked child alive & unselected", () => {
      const otherRect = API.createElement({
        type: "rectangle",
        id: "uf-other",
        x: 420,
        y: 20,
        width: 80,
        height: 80,
      });
      const unlockedFrame = API.createElement({
        type: "frame",
        id: "uf-frame",
        x: 20,
        y: 20,
        width: 240,
        height: 180,
        locked: false,
      });
      const lockedChild = API.createElement({
        type: "rectangle",
        id: "uf-locked-child",
        x: 50,
        y: 50,
        width: 100,
        height: 80,
        frameId: unlockedFrame.id,
        locked: true,
      });
      const lockedBoundText = API.createElement({
        type: "text",
        id: "uf-locked-text",
        x: 70,
        y: 70,
        width: 60,
        height: 25,
        text: "locked",
        containerId: lockedChild.id,
        frameId: unlockedFrame.id,
        locked: true,
      });
      const lockedChildWithText = {
        ...lockedChild,
        boundElements: [{ id: lockedBoundText.id, type: "text" as const }],
      };

      API.updateScene({
        elements: [
          otherRect,
          lockedChildWithText,
          lockedBoundText,
          unlockedFrame,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedFrame.id)!,
      ]);

      const beforeOrder = h.elements.map((el) => el.id);
      const beforeVersions = new Map(
        h.elements.map((el) => [el.id, el.version]),
      );
      const undoLenBefore = API.getUndoStack().length;
      const copyPerformSpy = vi.spyOn(actionCopy, "perform");

      try {
        // Cut, Flip, Z-index, Arrow nudge are blocked when frame contains a locked child
        const { event: cutEvent, setData } = createMockClipboardEvent();
        act(() => {
          h.app.actionManager.executeAction(actionCut, "keyboard", cutEvent);
        });
        expect(setData).not.toHaveBeenCalled();
        expect(copyPerformSpy).not.toHaveBeenCalled();

        API.executeAction(actionFlipHorizontal);
        API.executeAction(actionFlipVertical);
        API.executeAction(actionSendBackward);
        API.executeAction(actionBringForward);
        API.executeAction(actionSendToBack);
        API.executeAction(actionBringToFront);
        Keyboard.keyPress(KEYS.ARROW_RIGHT);

        expect(h.elements.map((el) => el.id)).toEqual(beforeOrder);
        expect(h.scene.getNonDeletedElement(unlockedFrame.id)!.x).toBe(20);
        expect(h.scene.getNonDeletedElement(lockedChild.id)!.x).toBe(50);
        for (const el of h.elements) {
          expect(el.version).toBe(beforeVersions.get(el.id));
        }
        expect(API.getUndoStack().length).toBe(undoLenBefore);
      } finally {
        copyPerformSpy.mockRestore();
      }

      // Delete removes unlockedFrame, clears frameId on locked child & bound text, keeps them alive & unselected
      API.executeAction(actionDeleteSelected);

      expect(API.getElement(unlockedFrame).isDeleted).toBe(true);
      expect(API.getElement(lockedChild).isDeleted).toBe(false);
      expect(API.getElement(lockedChild).frameId).toBeNull();
      expect(API.getElement(lockedBoundText).isDeleted).toBe(false);
      expect(API.getElement(lockedBoundText).frameId).toBeNull();
      expect(h.state.selectedElementIds[lockedChild.id]).toBeUndefined();
      expect(h.state.selectedElementIds[lockedBoundText.id]).toBeUndefined();
      expect(API.getSelectedElements().length).toBe(0);
    });

    it("blocks direct execution of Delete, Cut, Flip H/V, and Z-index actions when viewModeEnabled is true", () => {
      const rect1 = API.createElement({
        type: "rectangle",
        id: "vm-rect-1",
        x: 20,
        y: 20,
        width: 100,
        height: 100,
      });
      const rect2 = API.createElement({
        type: "rectangle",
        id: "vm-rect-2",
        x: 160,
        y: 20,
        width: 100,
        height: 100,
      });

      API.updateScene({
        elements: [rect1, rect2],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      API.setSelectedElements([h.scene.getNonDeletedElement(rect1.id)!]);
      API.setAppState({ viewModeEnabled: true });

      const beforeOrder = h.elements.map((el) => el.id);
      const beforeVersions = new Map(
        h.elements.map((el) => [el.id, el.version]),
      );
      const undoLenBefore = API.getUndoStack().length;
      const copyPerformSpy = vi.spyOn(actionCopy, "perform");

      try {
        API.executeAction(actionDeleteSelected);
        const { event: cutEvent, setData } = createMockClipboardEvent();
        act(() => {
          h.app.actionManager.executeAction(actionCut, "api", cutEvent);
        });
        expect(setData).not.toHaveBeenCalled();
        expect(copyPerformSpy).not.toHaveBeenCalled();

        API.executeAction(actionFlipHorizontal);
        API.executeAction(actionFlipVertical);
        API.executeAction(actionSendBackward);
        API.executeAction(actionBringForward);
        API.executeAction(actionSendToBack);
        API.executeAction(actionBringToFront);
        Keyboard.keyPress(KEYS.ARROW_RIGHT);

        expect(API.getElement(rect1).isDeleted).toBe(false);
        expect(API.getElement(rect1).x).toBe(20);
        expect(h.elements.map((el) => el.id)).toEqual(beforeOrder);
        for (const el of h.elements) {
          expect(el.version).toBe(beforeVersions.get(el.id));
        }
        expect(API.getUndoStack().length).toBe(undoLenBefore);
      } finally {
        copyPerformSpy.mockRestore();
      }
    });

    it("blocks point and element deletion when a locked linear element is defensively in selectedLinearElement.isEditing state", () => {
      const lockedLine = API.createElement({
        type: "line",
        id: "locked-editing-line",
        x: 50,
        y: 50,
        width: 200,
        height: 0,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 50),
          pointFrom<LocalPoint>(200, 0),
        ],
        locked: true,
      });

      API.updateScene({
        elements: [lockedLine],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const liveLine = h.scene.getNonDeletedElement(lockedLine.id);
      if (!liveLine || !isLinearElement(liveLine)) {
        throw new Error("Expected non-deleted linear element");
      }
      const linearEditor = new LinearElementEditor(
        liveLine,
        h.scene.getNonDeletedElementsMap(),
      );
      API.setAppState({
        selectedElementIds: { [lockedLine.id]: true },
        selectedLinearElement: {
          ...linearEditor,
          isEditing: true,
          selectedPointsIndices: [1],
        },
      });

      const versionBefore = liveLine.version;
      const undoLenBefore = API.getUndoStack().length;

      // Attempt single-point deletion
      API.executeAction(actionDeleteSelected);
      let after = h.scene.getNonDeletedElement(lockedLine.id);
      if (!after || !isLinearElement(after)) {
        throw new Error("Expected non-deleted linear element");
      }
      expect(after.isDeleted).toBe(false);
      expect(after.points.length).toBe(3);
      expect(after.version).toBe(versionBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // Attempt deleting all points (which would otherwise delete the whole linear element)
      API.setAppState({
        selectedLinearElement: {
          ...linearEditor,
          isEditing: true,
          selectedPointsIndices: [0, 1, 2],
        },
      });
      API.executeAction(actionDeleteSelected);
      after = h.scene.getNonDeletedElement(lockedLine.id);
      if (!after || !isLinearElement(after)) {
        throw new Error("Expected non-deleted linear element");
      }
      expect(after.isDeleted).toBe(false);
      expect(after.points.length).toBe(3);
      expect(after.version).toBe(versionBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);
    });

    it("arrow-key press and release on a locked bound arrow never mutates bindings or bumps version", () => {
      const rect = API.createElement({
        type: "rectangle",
        id: "locked-arrow-target",
        x: 220,
        y: 20,
        width: 100,
        height: 100,
        boundElements: [{ id: "locked-bound-arrow", type: "arrow" }],
      });
      const lockedArrow = API.createElement({
        type: "arrow",
        id: "locked-bound-arrow",
        x: 50,
        y: 70,
        width: 165,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(165, 0)],
        endBinding: {
          elementId: rect.id,
          fixedPoint: [0, 0.5],
          mode: "orbit",
        },
        locked: true,
      });

      API.updateScene({
        elements: [rect, lockedArrow],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      API.setSelectedElements([h.scene.getNonDeletedElement(lockedArrow.id)!]);

      const versionBefore = h.scene.getNonDeletedElement(
        lockedArrow.id,
      )!.version;
      const undoLenBefore = API.getUndoStack().length;

      Keyboard.keyPress(KEYS.ARROW_RIGHT);
      Keyboard.keyPress(KEYS.ARROW_DOWN);

      const afterArrow = h.scene.getNonDeletedElement(lockedArrow.id)!;
      expect(afterArrow.x).toBe(50);
      expect(afterArrow.y).toBe(70);
      expect(afterArrow.version).toBe(versionBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);
    });

    it("blocks deleting an unlocked arrow with locked bound text (both regular Delete and linear-editor delete-all-points) without dangling containerId", () => {
      const unlockedArrow = API.createElement({
        type: "arrow",
        id: "asym-unlocked-arrow",
        x: 40,
        y: 60,
        width: 180,
        height: 0,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(90, 40),
          pointFrom<LocalPoint>(180, 0),
        ],
        boundElements: [{ id: "asym-locked-arrow-text", type: "text" }],
        locked: false,
      });
      const lockedText = API.createElement({
        type: "text",
        id: "asym-locked-arrow-text",
        x: 110,
        y: 70,
        width: 60,
        height: 25,
        text: "label",
        containerId: unlockedArrow.id,
        locked: true,
      });

      API.updateScene({
        elements: [unlockedArrow, lockedText],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedArrow.id)!,
      ]);

      const arrowVersionBefore = h.scene.getNonDeletedElement(
        unlockedArrow.id,
      )!.version;
      const textVersionBefore = h.scene.getNonDeletedElement(
        lockedText.id,
      )!.version;
      const undoLenBefore = API.getUndoStack().length;

      // Context menu hides Delete for container with locked bound text
      mouse.rightClickAt(40, 60);
      const contextMenu = UI.queryContextMenu();
      expect(contextMenu).not.toBeNull();
      expect(
        contextMenu?.querySelector(`li[data-testid="deleteSelectedElements"]`),
      ).toBeNull();
      expect(contextMenu?.lastElementChild?.tagName).not.toBe("HR");

      // Regular Delete blocked
      API.executeAction(actionDeleteSelected);
      const liveArrow = h.scene.getNonDeletedElement(unlockedArrow.id);
      if (!liveArrow || !isLinearElement(liveArrow)) {
        throw new Error("Expected unlocked arrow to survive deletion");
      }
      const liveTextAfterDelete = h.scene.getNonDeletedElement(lockedText.id);
      if (!liveTextAfterDelete || !isTextElement(liveTextAfterDelete)) {
        throw new Error("Expected locked bound text to survive deletion");
      }
      expect(liveArrow.isDeleted).toBe(false);
      expect(liveArrow.version).toBe(arrowVersionBefore);
      expect(liveTextAfterDelete.isDeleted).toBe(false);
      expect(liveTextAfterDelete.containerId).toBe(unlockedArrow.id);
      expect(liveTextAfterDelete.version).toBe(textVersionBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // Linear editor delete-all-points also blocked
      const linearEditor = new LinearElementEditor(
        liveArrow,
        h.scene.getNonDeletedElementsMap(),
      );
      API.setAppState({
        selectedElementIds: { [unlockedArrow.id]: true },
        selectedLinearElement: {
          ...linearEditor,
          isEditing: true,
          selectedPointsIndices: [0, 1, 2],
        },
      });
      API.executeAction(actionDeleteSelected);

      const arrowAfterEdit = h.scene.getNonDeletedElement(unlockedArrow.id);
      if (!arrowAfterEdit || !isLinearElement(arrowAfterEdit)) {
        throw new Error("Expected unlocked arrow to survive linear deletion");
      }
      const textAfterEdit = h.scene.getNonDeletedElement(lockedText.id);
      if (!textAfterEdit || !isTextElement(textAfterEdit)) {
        throw new Error(
          "Expected locked bound text to survive linear deletion",
        );
      }
      expect(arrowAfterEdit.isDeleted).toBe(false);
      expect(arrowAfterEdit.points.length).toBe(3);
      expect(arrowAfterEdit.version).toBe(arrowVersionBefore);
      expect(textAfterEdit.isDeleted).toBe(false);
      expect(textAfterEdit.containerId).toBe(unlockedArrow.id);
      expect(textAfterEdit.version).toBe(textVersionBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);
    });

    it("blocks deleting an unlocked rectangle with locked bound text without mutating locked text or leaving dangling containerId", () => {
      const otherUnlocked = API.createElement({
        type: "rectangle",
        id: "asym-other-rect",
        x: 300,
        y: 20,
        width: 80,
        height: 80,
      });
      const unlockedRect = API.createElement({
        type: "rectangle",
        id: "asym-unlocked-rect",
        x: 20,
        y: 20,
        width: 120,
        height: 80,
        boundElements: [{ id: "asym-locked-rect-text", type: "text" }],
        locked: false,
      });
      const lockedText = API.createElement({
        type: "text",
        id: "asym-locked-rect-text",
        x: 40,
        y: 40,
        width: 60,
        height: 25,
        text: "locked-label",
        containerId: unlockedRect.id,
        locked: true,
      });

      API.updateScene({
        elements: [otherUnlocked, unlockedRect, lockedText],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      API.setSelectedElements([h.scene.getNonDeletedElement(unlockedRect.id)!]);

      const rectVersionBefore = h.scene.getNonDeletedElement(
        unlockedRect.id,
      )!.version;
      const textVersionBefore = h.scene.getNonDeletedElement(
        lockedText.id,
      )!.version;
      const undoLenBefore = API.getUndoStack().length;

      // Direct Delete on unlockedRect alone is a complete no-op
      API.executeAction(actionDeleteSelected);
      expect(API.getElement(unlockedRect).isDeleted).toBe(false);
      expect(API.getElement(unlockedRect).version).toBe(rectVersionBefore);
      const textAfterSingle = h.scene.getNonDeletedElement(lockedText.id);
      if (!textAfterSingle || !isTextElement(textAfterSingle)) {
        throw new Error("Expected locked text to remain alive");
      }
      expect(textAfterSingle.containerId).toBe(unlockedRect.id);
      expect(textAfterSingle.version).toBe(textVersionBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // Mixed selection [otherUnlocked, unlockedRect]: deletes only otherUnlocked
      API.setSelectedElements([
        h.scene.getNonDeletedElement(otherUnlocked.id)!,
        h.scene.getNonDeletedElement(unlockedRect.id)!,
      ]);
      API.executeAction(actionDeleteSelected);
      expect(API.getElement(otherUnlocked).isDeleted).toBe(true);
      expect(API.getElement(unlockedRect).isDeleted).toBe(false);
      expect(API.getElement(unlockedRect).version).toBe(rectVersionBefore);
      const textAfterMixed = h.scene.getNonDeletedElement(lockedText.id);
      if (!textAfterMixed || !isTextElement(textAfterMixed)) {
        throw new Error("Expected locked text to remain alive");
      }
      expect(textAfterMixed.containerId).toBe(unlockedRect.id);
      expect(textAfterMixed.version).toBe(textVersionBefore);
    });

    it("blocks deleting unlocked bound text of a locked container (directly or via withFrameChildren) without mutating container boundElements", () => {
      const unlockedFrame = API.createElement({
        type: "frame",
        id: "asym-parent-frame",
        x: 0,
        y: 0,
        width: 260,
        height: 200,
        locked: false,
      });
      const lockedRect = API.createElement({
        type: "rectangle",
        id: "asym-locked-rect",
        x: 30,
        y: 30,
        width: 140,
        height: 90,
        frameId: unlockedFrame.id,
        boundElements: [{ id: "asym-unlocked-bound-text", type: "text" }],
        locked: true,
      });
      const unlockedBoundText = API.createElement({
        type: "text",
        id: "asym-unlocked-bound-text",
        x: 50,
        y: 50,
        width: 80,
        height: 25,
        text: "unlocked-label",
        containerId: lockedRect.id,
        frameId: unlockedFrame.id,
        locked: false,
      });

      API.updateScene({
        elements: [lockedRect, unlockedBoundText, unlockedFrame],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      // 1. Direct Delete of unlockedBoundText is blocked
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedBoundText.id)!,
      ]);
      const rectVersionBefore = h.scene.getNonDeletedElement(
        lockedRect.id,
      )!.version;
      const textVersionBefore = h.scene.getNonDeletedElement(
        unlockedBoundText.id,
      )!.version;
      const undoLenBefore = API.getUndoStack().length;

      API.executeAction(actionDeleteSelected);
      expect(API.getElement(unlockedBoundText).isDeleted).toBe(false);
      expect(API.getElement(unlockedBoundText).version).toBe(textVersionBefore);
      expect(API.getElement(lockedRect).version).toBe(rectVersionBefore);
      expect(API.getElement(lockedRect).boundElements).toEqual([
        { id: unlockedBoundText.id, type: "text" },
      ]);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // 2. Deleting parent unlocked frame with withFrameChildren: true still preserves lockedRect and its unlockedBoundText
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedFrame.id)!,
      ]);
      act(() => {
        h.app.actionManager.executeAction(actionDeleteSelected, "api", {
          withFrameChildren: true,
        });
      });

      expect(API.getElement(unlockedFrame).isDeleted).toBe(true);
      expect(API.getElement(lockedRect).isDeleted).toBe(false);
      expect(API.getElement(lockedRect).frameId).toBeNull();
      expect(API.getElement(lockedRect).boundElements).toEqual([
        { id: unlockedBoundText.id, type: "text" },
      ]);
      expect(API.getElement(unlockedBoundText).isDeleted).toBe(false);
      expect(API.getElement(unlockedBoundText).frameId).toBeNull();
    });

    it("blocks Delete, Cut, Flip H/V, Z-index, Arrow nudge, and hides destructive context menu items for an unlocked child inside a locked frame", () => {
      const otherRect = API.createElement({
        type: "rectangle",
        id: "lf-other-rect",
        x: 420,
        y: 20,
        width: 80,
        height: 80,
      });
      const lockedFrame = API.createElement({
        type: "frame",
        id: "lf-locked-frame",
        x: 20,
        y: 20,
        width: 260,
        height: 200,
        locked: true,
      });
      const unlockedChild = API.createElement({
        type: "rectangle",
        id: "lf-unlocked-child",
        x: 60,
        y: 60,
        width: 100,
        height: 80,
        backgroundColor: "blue",
        fillStyle: "solid",
        frameId: lockedFrame.id,
        locked: false,
      });

      API.updateScene({
        elements: [otherRect, unlockedChild, lockedFrame],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      // Right-click unlocked child inside locked frame -> context menu hides Cut, Flip, Z-index, Delete (no trailing <hr>), keeps Copy & Lock/Unlock
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedChild.id)!,
      ]);
      mouse.rightClickAt(100, 100);
      const contextMenu = UI.queryContextMenu();
      expect(contextMenu).not.toBeNull();
      for (const actionName of [
        "cut",
        "flipHorizontal",
        "flipVertical",
        "sendBackward",
        "bringForward",
        "sendToBack",
        "bringToFront",
        "deleteSelectedElements",
      ]) {
        expect(
          contextMenu?.querySelector(`li[data-testid="${actionName}"]`),
        ).toBeNull();
      }
      expect(
        contextMenu?.querySelector(`li[data-testid="copy"]`),
      ).not.toBeNull();
      expect(
        contextMenu?.querySelector(`li[data-testid="toggleElementLock"]`),
      ).not.toBeNull();
      expect(contextMenu?.lastElementChild?.tagName).not.toBe("HR");

      // Re-select unlockedChild directly in case right-click targeted anything else
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedChild.id)!,
      ]);
      const beforeOrder = h.elements.map((el) => el.id);
      const beforeVersions = new Map(
        h.elements.map((el) => [el.id, el.version]),
      );
      const undoLenBefore = API.getUndoStack().length;
      const copyPerformSpy = vi.spyOn(actionCopy, "perform");

      try {
        Keyboard.keyPress(KEYS.DELETE);
        API.executeAction(actionDeleteSelected);

        const { event: cutEvent, setData } = createMockClipboardEvent();
        act(() => {
          h.app.actionManager.executeAction(actionCut, "keyboard", cutEvent);
        });
        expect(setData).not.toHaveBeenCalled();
        expect(copyPerformSpy).not.toHaveBeenCalled();

        API.executeAction(actionFlipHorizontal);
        API.executeAction(actionFlipVertical);
        API.executeAction(actionSendBackward);
        API.executeAction(actionBringForward);
        API.executeAction(actionSendToBack);
        API.executeAction(actionBringToFront);
        Keyboard.keyPress(KEYS.ARROW_RIGHT);
        Keyboard.keyPress(KEYS.ARROW_DOWN);

        const liveChild = h.scene.getNonDeletedElement(unlockedChild.id)!;
        expect(liveChild.isDeleted).toBe(false);
        expect(liveChild.x).toBe(60);
        expect(liveChild.y).toBe(60);
        expect(liveChild.frameId).toBe(lockedFrame.id);
        expect(h.elements.map((el) => el.id)).toEqual(beforeOrder);
        for (const el of h.elements) {
          expect(el.version).toBe(beforeVersions.get(el.id));
        }
        expect(API.getUndoStack().length).toBe(undoLenBefore);
      } finally {
        copyPerformSpy.mockRestore();
      }
    });
  });

  describe("locked element styles, properties, panel, eyedropper, sticky notes & command palette (#91b-1)", () => {
    it("hides desktop Styles Panel, hides pasteStyles in context menu, and blocks G/S/Shift+F/I/Shift+G/Shift+S shortcuts for locked elements and unlocked children in locked frames", () => {
      const lockedRect = API.createElement({
        type: "rectangle",
        id: "sp-locked-rect",
        x: 20,
        y: 20,
        width: 100,
        height: 100,
        backgroundColor: "#ffec99",
        fillStyle: "solid",
        locked: true,
      });
      const lockedText = API.createElement({
        type: "text",
        id: "sp-locked-text",
        x: 40,
        y: 40,
        width: 60,
        height: 25,
        text: "locked",
        containerId: lockedRect.id,
        locked: true,
      });
      const lockedRectWithText = {
        ...lockedRect,
        boundElements: [{ id: lockedText.id, type: "text" as const }],
      };
      const lockedFrame = API.createElement({
        type: "frame",
        id: "sp-locked-frame",
        x: 200,
        y: 20,
        width: 200,
        height: 160,
        locked: true,
      });
      const unlockedChildInLockedFrame = API.createElement({
        type: "rectangle",
        id: "sp-child-in-locked-frame",
        x: 230,
        y: 50,
        width: 100,
        height: 80,
        backgroundColor: "#a5d8ff",
        fillStyle: "solid",
        frameId: lockedFrame.id,
        locked: false,
      });

      API.setElements([
        lockedRectWithText,
        lockedText,
        unlockedChildInLockedFrame,
        lockedFrame,
      ]);

      // 1. Right-click locked element
      mouse.rightClickAt(60, 60);
      expect(API.getSelectedElement().id).toBe(lockedRect.id);
      expect(
        showSelectedShapeActions(h.state, h.scene.getNonDeletedElements()),
      ).toBe(false);
      expect(
        GlobalTestState.renderResult.container.querySelector(
          ".selected-shape-actions",
        ),
      ).toBeNull();

      const contextMenu = UI.queryContextMenu();
      expect(contextMenu).not.toBeNull();
      expect(
        contextMenu?.querySelector(`li[data-testid="pasteStyles"]`),
      ).toBeNull();
      expect(
        contextMenu?.querySelector(`li[data-testid="copyStyles"]`),
      ).not.toBeNull();

      // Style/font/eyedropper shortcuts do not open popups or EyeDropper
      Keyboard.keyPress(KEYS.G);
      expect(h.state.openPopup).toBeNull();
      Keyboard.keyPress(KEYS.S);
      expect(h.state.openPopup).toBeNull();
      Keyboard.withModifierKeys({ shift: true }, () => {
        Keyboard.keyPress(KEYS.F);
      });
      expect(h.state.openPopup).toBeNull();
      Keyboard.keyPress(KEYS.I);
      expect(
        GlobalTestState.renderResult.container.querySelector(
          ".excalidraw-eye-dropper-backdrop",
        ),
      ).toBeNull();
      Keyboard.withModifierKeys({ shift: true }, () => {
        Keyboard.keyPress(KEYS.G);
        Keyboard.keyPress(KEYS.S);
      });
      expect(
        GlobalTestState.renderResult.container.querySelector(
          ".excalidraw-eye-dropper-backdrop",
        ),
      ).toBeNull();

      // 2. Unlocked child inside locked frame also hides Styles Panel & pasteStyles
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedChildInLockedFrame.id)!,
      ]);
      expect(
        showSelectedShapeActions(h.state, h.scene.getNonDeletedElements()),
      ).toBe(false);
      mouse.rightClickAt(260, 80);
      const childMenu = UI.queryContextMenu();
      expect(childMenu).not.toBeNull();
      expect(
        childMenu?.querySelector(`li[data-testid="pasteStyles"]`),
      ).toBeNull();
      expect(
        childMenu?.querySelector(`li[data-testid="copyStyles"]`),
      ).not.toBeNull();
    });

    it("actionCopyStyles works on locked elements while actionPasteStyles no-ops on locked selections and applies partially to unlocked-only in mixed selections", () => {
      const sourceRect = API.createElement({
        type: "rectangle",
        id: "ps-source",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        strokeColor: "#e03131",
        backgroundColor: "#a5d8ff",
        fillStyle: "cross-hatch",
        opacity: 60,
        locked: true,
      });
      const lockedTarget = API.createElement({
        type: "rectangle",
        id: "ps-locked-target",
        x: 140,
        y: 0,
        width: 100,
        height: 100,
        strokeColor: "#1e1e1e",
        backgroundColor: "transparent",
        fillStyle: "hachure",
        opacity: 100,
        locked: true,
      });
      const lockedFrame = API.createElement({
        type: "frame",
        id: "ps-locked-frame",
        x: 280,
        y: 0,
        width: 180,
        height: 140,
        locked: true,
      });
      const childInLockedFrame = API.createElement({
        type: "rectangle",
        id: "ps-child-in-locked-frame",
        x: 300,
        y: 20,
        width: 100,
        height: 80,
        strokeColor: "#1e1e1e",
        backgroundColor: "transparent",
        opacity: 100,
        frameId: lockedFrame.id,
        locked: false,
      });
      const unlockedTarget = API.createElement({
        type: "rectangle",
        id: "ps-unlocked-target",
        x: 0,
        y: 160,
        width: 100,
        height: 100,
        strokeColor: "#1e1e1e",
        backgroundColor: "transparent",
        fillStyle: "hachure",
        opacity: 100,
        locked: false,
      });

      API.updateScene({
        elements: [
          sourceRect,
          lockedTarget,
          childInLockedFrame,
          lockedFrame,
          unlockedTarget,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      // Read-only copyStyles succeeds on locked source
      API.setSelectedElements([h.scene.getNonDeletedElement(sourceRect.id)!]);
      API.executeAction(actionCopyStyles);

      // Paste onto locked target is a complete no-op (0 version bump, 0 Undo entry)
      API.setSelectedElements([h.scene.getNonDeletedElement(lockedTarget.id)!]);
      const lockedVersionBefore = h.scene.getNonDeletedElement(
        lockedTarget.id,
      )!.version;
      const undoLenBefore = API.getUndoStack().length;
      API.executeAction(actionPasteStyles);
      expect(API.getElement(lockedTarget).strokeColor).toBe("#1e1e1e");
      expect(API.getElement(lockedTarget).backgroundColor).toBe("transparent");
      expect(API.getElement(lockedTarget).opacity).toBe(100);
      expect(API.getElement(lockedTarget).version).toBe(lockedVersionBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // Paste onto unlocked child inside locked frame is also a no-op
      API.setSelectedElements([
        h.scene.getNonDeletedElement(childInLockedFrame.id)!,
      ]);
      const childVersionBefore = h.scene.getNonDeletedElement(
        childInLockedFrame.id,
      )!.version;
      API.executeAction(actionPasteStyles);
      expect(API.getElement(childInLockedFrame).strokeColor).toBe("#1e1e1e");
      expect(API.getElement(childInLockedFrame).version).toBe(
        childVersionBefore,
      );
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // Mixed selection [unlockedTarget, lockedTarget]: pastes ONLY onto unlockedTarget
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedTarget.id)!,
        h.scene.getNonDeletedElement(lockedTarget.id)!,
      ]);
      API.executeAction(actionPasteStyles);
      expect(API.getElement(unlockedTarget).strokeColor).toBe("#e03131");
      expect(API.getElement(unlockedTarget).backgroundColor).toBe("#a5d8ff");
      expect(API.getElement(unlockedTarget).fillStyle).toBe("cross-hatch");
      expect(API.getElement(unlockedTarget).opacity).toBe(60);
      expect(API.getElement(lockedTarget).strokeColor).toBe("#1e1e1e");
      expect(API.getElement(lockedTarget).backgroundColor).toBe("transparent");
      expect(API.getElement(lockedTarget).opacity).toBe(100);
      expect(API.getElement(lockedTarget).version).toBe(lockedVersionBefore);
    });

    it("actionProperties no-op on all-locked selections without mutating elements, currentItem* defaults, or Undo history; apply partially on mixed selections; and still update defaults when nothing is selected", async () => {
      const lockedRect = API.createElement({
        type: "rectangle",
        id: "prop-locked-rect",
        x: 20,
        y: 20,
        width: 100,
        height: 80,
        strokeColor: "#1e1e1e",
        backgroundColor: "transparent",
        fillStyle: "hachure",
        strokeWidth: 2,
        strokeStyle: "solid",
        roughness: 1,
        opacity: 100,
        roundness: null,
        locked: true,
      });
      const lockedText = API.createElement({
        type: "text",
        id: "prop-locked-text",
        x: 40,
        y: 40,
        width: 60,
        height: 25,
        text: "locked",
        fontSize: FONT_SIZES.md,
        fontFamily: FONT_FAMILY.Excalifont,
        textAlign: "left",
        verticalAlign: VERTICAL_ALIGN.MIDDLE,
        containerId: lockedRect.id,
        locked: true,
      });
      const lockedRectWithText = {
        ...lockedRect,
        boundElements: [{ id: lockedText.id, type: "text" as const }],
      };
      const lockedClosedLine = API.createElement({
        type: "line",
        id: "prop-locked-closed-line",
        x: 200,
        y: 20,
        width: 100,
        height: 100,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 0),
          pointFrom<LocalPoint>(50, 100),
          pointFrom<LocalPoint>(0, 0),
        ],
        polygon: false,
        locked: true,
      });
      const lockedArrow = API.createElement({
        type: "arrow",
        id: "prop-locked-arrow",
        x: 20,
        y: 160,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        startArrowhead: null,
        endArrowhead: "arrow",
        locked: true,
      });
      const unlockedRect = API.createElement({
        type: "rectangle",
        id: "prop-unlocked-rect",
        x: 200,
        y: 160,
        width: 100,
        height: 80,
        strokeColor: "#1e1e1e",
        backgroundColor: "transparent",
        opacity: 100,
        locked: false,
      });

      API.updateScene({
        elements: [
          lockedRectWithText,
          lockedText,
          lockedClosedLine,
          lockedArrow,
          unlockedRect,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      // 1. All-locked labeled rect: every property action is a no-op (0 mutation, 0 currentItem* change, 0 Undo)
      API.setSelectedElements([h.scene.getNonDeletedElement(lockedRect.id)!]);
      const defaultStrokeBefore = h.state.currentItemStrokeColor;
      const defaultBgBefore = h.state.currentItemBackgroundColor;
      const defaultFillBefore = h.state.currentItemFillStyle;
      const defaultOpacityBefore = h.state.currentItemOpacity;
      const defaultFontSizeBefore = h.state.currentItemFontSize;
      const defaultFontFamilyBefore = h.state.currentItemFontFamily;
      const defaultTextAlignBefore = h.state.currentItemTextAlign;
      const lockedRectVersionBefore = h.scene.getNonDeletedElement(
        lockedRect.id,
      )!.version;
      const lockedTextVersionBefore = h.scene.getNonDeletedElement(
        lockedText.id,
      )!.version;
      const undoLenBefore = API.getUndoStack().length;

      act(() => {
        h.app.actionManager.executeAction(actionChangeStrokeColor, "ui", {
          color: "#e03131",
        });
        h.app.actionManager.executeAction(actionChangeBackgroundColor, "ui", {
          color: "#a5d8ff",
        });
        h.app.actionManager.executeAction(actionChangeFillStyle, "ui", "solid");
        h.app.actionManager.executeAction(
          actionChangeStrokeWidth,
          "ui",
          "bold",
        );
        h.app.actionManager.executeAction(actionChangeSloppiness, "ui", 2);
        h.app.actionManager.executeAction(
          actionChangeStrokeStyle,
          "ui",
          "dashed",
        );
        h.app.actionManager.executeAction(actionChangeOpacity, "ui", 40);
        h.app.actionManager.executeAction(actionChangeRoundness, "ui", "round");
        h.app.actionManager.executeAction(
          actionChangeFontSize,
          "ui",
          FONT_SIZES.xl,
        );
        h.app.actionManager.executeAction(actionIncreaseFontSize, "keyboard");
        h.app.actionManager.executeAction(actionDecreaseFontSize, "keyboard");
        h.app.actionManager.executeAction(actionChangeFontFamily, "ui", {
          currentItemFontFamily: FONT_FAMILY.Helvetica,
          currentHoveredFontFamily: null,
        });
        h.app.actionManager.executeAction(actionChangeTextAlign, "ui", "right");
        h.app.actionManager.executeAction(
          actionChangeVerticalAlign,
          "ui",
          VERTICAL_ALIGN.BOTTOM,
        );
      });
      Keyboard.withModifierKeys({ ctrl: true, shift: true }, () => {
        Keyboard.keyPress(KEYS.CHEVRON_RIGHT);
        Keyboard.keyPress(KEYS.CHEVRON_LEFT);
      });

      // Also test resetAll with cached locked element does not mutate it
      const fakeCachedLocked = {
        ...h.scene.getNonDeletedElement(lockedText.id)!,
        fontFamily: FONT_FAMILY.Helvetica,
      };
      act(() => {
        h.app.actionManager.executeAction(actionChangeFontFamily, "ui", {
          resetAll: true,
          cachedElements: arrayToMap([fakeCachedLocked]),
          currentItemFontFamily: undefined,
          currentHoveredFontFamily: null,
        });
      });

      expect(API.getElement(lockedRect).strokeColor).toBe("#1e1e1e");
      expect(API.getElement(lockedRect).backgroundColor).toBe("transparent");
      expect(API.getElement(lockedRect).opacity).toBe(100);
      expect(API.getElement(lockedRect).version).toBe(lockedRectVersionBefore);
      const liveLockedText = h.scene.getNonDeletedElement(lockedText.id);
      if (!liveLockedText || !isTextElement(liveLockedText)) {
        throw new Error("Expected locked text");
      }
      expect(liveLockedText.fontSize).toBe(FONT_SIZES.md);
      expect(liveLockedText.fontFamily).toBe(FONT_FAMILY.Excalifont);
      expect(liveLockedText.textAlign).toBe("left");
      expect(liveLockedText.verticalAlign).toBe(VERTICAL_ALIGN.MIDDLE);
      expect(liveLockedText.version).toBe(lockedTextVersionBefore);
      expect(h.state.currentItemStrokeColor).toBe(defaultStrokeBefore);
      expect(h.state.currentItemBackgroundColor).toBe(defaultBgBefore);
      expect(h.state.currentItemFillStyle).toBe(defaultFillBefore);
      expect(h.state.currentItemOpacity).toBe(defaultOpacityBefore);
      expect(h.state.currentItemFontSize).toBe(defaultFontSizeBefore);
      expect(h.state.currentItemFontFamily).toBe(defaultFontFamilyBefore);
      expect(h.state.currentItemTextAlign).toBe(defaultTextAlignBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // 2. Locked closed line must NOT be promoted to polygon on backgroundColor change
      API.setSelectedElements([
        h.scene.getNonDeletedElement(lockedClosedLine.id)!,
      ]);
      const lineVersionBefore = h.scene.getNonDeletedElement(
        lockedClosedLine.id,
      )!.version;
      act(() => {
        h.app.actionManager.executeAction(actionChangeBackgroundColor, "ui", {
          color: "#a5d8ff",
        });
      });
      const liveLine = h.scene.getNonDeletedElement(lockedClosedLine.id);
      if (!liveLine || !isLinearElement(liveLine)) {
        throw new Error("Expected locked closed line");
      }
      expect(liveLine.backgroundColor).toBe("transparent");
      expect("polygon" in liveLine && liveLine.polygon).toBe(false);
      expect(liveLine.version).toBe(lineVersionBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // 3. Locked arrow: arrowhead & arrowType changes are no-ops
      API.setSelectedElements([h.scene.getNonDeletedElement(lockedArrow.id)!]);
      const arrowVersionBefore = h.scene.getNonDeletedElement(
        lockedArrow.id,
      )!.version;
      const defaultArrowTypeBefore = h.state.currentItemArrowType;
      act(() => {
        h.app.actionManager.executeAction(actionChangeArrowhead, "ui", {
          position: "start",
          type: "triangle",
        });
        h.app.actionManager.executeAction(
          actionChangeArrowType,
          "ui",
          ARROW_TYPE.elbow,
        );
      });
      const liveArrow = h.scene.getNonDeletedElement(
        lockedArrow.id,
      ) as ExcalidrawArrowElement;
      expect(liveArrow.startArrowhead).toBeNull();
      expect(liveArrow.elbowed).toBe(false);
      expect(liveArrow.version).toBe(arrowVersionBefore);
      expect(h.state.currentItemArrowType).toBe(defaultArrowTypeBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // 4. Mixed selection [unlockedRect, lockedRect]: updates ONLY unlockedRect
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedRect.id)!,
        h.scene.getNonDeletedElement(lockedRect.id)!,
      ]);
      act(() => {
        h.app.actionManager.executeAction(actionChangeStrokeColor, "ui", {
          color: "#2f9e44",
        });
      });
      expect(API.getElement(unlockedRect).strokeColor).toBe("#2f9e44");
      expect(API.getElement(lockedRect).strokeColor).toBe("#1e1e1e");
      expect(API.getElement(lockedRect).version).toBe(lockedRectVersionBefore);

      // 5. Empty selection still allows updating currentItem* tool defaults
      API.clearSelection();
      act(() => {
        h.app.actionManager.executeAction(actionChangeStrokeColor, "ui", {
          color: "#1971c2",
        });
      });
      expect(h.state.currentItemStrokeColor).toBe("#1971c2");
    });

    it("syncStickyNoteInk and relayoutStickyNotes skip locked sticky notes, locked labels, and sticky notes in locked frames", () => {
      const lockedNote = API.createElement({
        type: "stickynote",
        id: "sn-locked-note",
        x: 20,
        y: 20,
        width: 180,
        height: 180,
        strokeColor: "#e03131",
        backgroundColor: "#ffec99",
        locked: true,
      });
      const lockedNoteLabel = API.createElement({
        type: "text",
        id: "sn-locked-label",
        x: 30,
        y: 30,
        width: 120,
        height: 30,
        text: "sticky text",
        strokeColor: "#1971c2",
        containerId: lockedNote.id,
        locked: true,
      });
      const lockedNoteWithLabel = {
        ...lockedNote,
        boundElements: [{ id: lockedNoteLabel.id, type: "text" as const }],
      };

      const unlockedNote = API.createElement({
        type: "stickynote",
        id: "sn-unlocked-note",
        x: 240,
        y: 20,
        width: 180,
        height: 180,
        strokeColor: "#e03131",
        backgroundColor: "#ffec99",
        locked: false,
      });
      const lockedLabelOnUnlockedNote = API.createElement({
        type: "text",
        id: "sn-locked-label-2",
        x: 250,
        y: 30,
        width: 120,
        height: 30,
        text: "locked label",
        strokeColor: "#1971c2",
        containerId: unlockedNote.id,
        locked: true,
      });
      const unlockedNoteWithLockedLabel = {
        ...unlockedNote,
        boundElements: [
          { id: lockedLabelOnUnlockedNote.id, type: "text" as const },
        ],
      };

      const lockedFrame = API.createElement({
        type: "frame",
        id: "sn-locked-frame",
        x: 460,
        y: 0,
        width: 240,
        height: 240,
        locked: true,
      });
      const framedNote = API.createElement({
        type: "stickynote",
        id: "sn-framed-note",
        x: 480,
        y: 20,
        width: 180,
        height: 180,
        strokeColor: "#e03131",
        backgroundColor: "#ffec99",
        frameId: lockedFrame.id,
        locked: false,
      });
      const framedLabel = API.createElement({
        type: "text",
        id: "sn-framed-label",
        x: 490,
        y: 30,
        width: 120,
        height: 30,
        text: "framed sticky",
        strokeColor: "#1971c2",
        containerId: framedNote.id,
        frameId: lockedFrame.id,
        locked: false,
      });
      const framedNoteWithLabel = {
        ...framedNote,
        boundElements: [{ id: framedLabel.id, type: "text" as const }],
      };

      const elements = [
        lockedNoteWithLabel,
        lockedNoteLabel,
        unlockedNoteWithLockedLabel,
        lockedLabelOnUnlockedNote,
        framedNoteWithLabel,
        framedLabel,
        lockedFrame,
      ];
      const prevMap = arrayToMap(elements);

      const afterInk = syncStickyNoteInk(elements, prevMap);
      expect(afterInk).toBe(elements);

      const afterRelayout = relayoutStickyNotes(
        elements,
        new Set([lockedNote.id, unlockedNote.id, framedNote.id]),
        { renderEnvironment: h.app.renderEnvironment },
      );
      expect(afterRelayout).toBe(elements);
    });

    it("mixed selection [unlockedImage, lockedRect] does not falsely enable single-selection cropEditor or hyperlink in shapeActionPredicates", () => {
      const unlockedImage = API.createElement({
        type: "image",
        id: "mix-unlocked-img",
        x: 20,
        y: 20,
        width: 120,
        height: 90,
        locked: false,
      });
      const lockedRect = API.createElement({
        type: "rectangle",
        id: "mix-locked-rect",
        x: 200,
        y: 20,
        width: 100,
        height: 80,
        locked: true,
      });

      API.setElements([unlockedImage, lockedRect]);
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedImage.id)!,
        h.scene.getNonDeletedElement(lockedRect.id)!,
      ]);

      const elementsMap = h.scene.getNonDeletedElementsMap();
      const targetElements = [h.scene.getNonDeletedElement(unlockedImage.id)!];
      const predicates = getShapeActionPredicates(
        h.state,
        targetElements,
        elementsMap,
        h.app,
      );

      expect(predicates.hasSelection).toBe(true);
      expect(predicates.cropEditor).toBe(false);
      expect(predicates.link).toBe(false);
      expect(predicates.linkSingleOnly).toBe(false);
      expect(predicates.layers).toBe(false);
    });

    it("EyeDropper preview and commit skip locked elements, do not overwrite currentItem* on all-locked selections, and block in viewModeEnabled", async () => {
      const lockedRect = API.createElement({
        type: "rectangle",
        id: "ed-locked-rect",
        x: 20,
        y: 20,
        width: 100,
        height: 100,
        backgroundColor: "#ffec99",
        strokeColor: "#1e1e1e",
        locked: true,
      });
      const unlockedRect = API.createElement({
        type: "rectangle",
        id: "ed-unlocked-rect",
        x: 160,
        y: 20,
        width: 100,
        height: 100,
        backgroundColor: "#ffec99",
        strokeColor: "#1e1e1e",
        locked: false,
      });

      API.updateScene({
        elements: [lockedRect, unlockedRect],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const ctx = h.app.canvas.getContext("2d")!;
      const getImageDataSpy = vi.spyOn(ctx, "getImageData").mockReturnValue({
        data: new Uint8ClampedArray([224, 49, 49, 255]),
      } as ImageData);

      try {
        // 1. Mixed selection [unlockedRect, lockedRect]: EyeDropper updates ONLY unlockedRect
        API.setSelectedElements([
          h.scene.getNonDeletedElement(unlockedRect.id)!,
          h.scene.getNonDeletedElement(lockedRect.id)!,
        ]);
        const lockedVersionBefore = h.scene.getNonDeletedElement(
          lockedRect.id,
        )!.version;

        Keyboard.keyPress(KEYS.I);
        const backdrop = await waitFor(() => {
          const el =
            GlobalTestState.renderResult.container.querySelector<HTMLDivElement>(
              ".excalidraw-eye-dropper-backdrop",
            );
          expect(el).not.toBeNull();
          return el!;
        });

        fireEvent.pointerDown(backdrop, { clientX: 50, clientY: 50 });
        fireEvent.pointerMove(window, { clientX: 50, clientY: 50 });
        expect(API.getElement(unlockedRect).backgroundColor).toBe("#e03131");
        expect(API.getElement(lockedRect).backgroundColor).toBe("#ffec99");
        expect(API.getElement(lockedRect).version).toBe(lockedVersionBefore);

        fireEvent.pointerUp(backdrop, { clientX: 50, clientY: 50 });
        expect(API.getElement(unlockedRect).backgroundColor).toBe("#e03131");
        expect(API.getElement(lockedRect).backgroundColor).toBe("#ffec99");
        expect(API.getElement(lockedRect).version).toBe(lockedVersionBefore);

        // 2. All-locked selection: pressing I does not open EyeDropper and does not overwrite currentItemBackgroundColor
        API.setSelectedElements([h.scene.getNonDeletedElement(lockedRect.id)!]);
        const defaultBgBefore = h.state.currentItemBackgroundColor;
        Keyboard.keyPress(KEYS.I);
        expect(
          GlobalTestState.renderResult.container.querySelector(
            ".excalidraw-eye-dropper-backdrop",
          ),
        ).toBeNull();
        expect(h.state.currentItemBackgroundColor).toBe(defaultBgBefore);
        expect(API.getElement(lockedRect).backgroundColor).toBe("#ffec99");
        expect(API.getElement(lockedRect).version).toBe(lockedVersionBefore);

        // 3. View mode blocks EyeDropper opening even with empty selection
        API.clearSelection();
        API.setAppState({ viewModeEnabled: true });
        Keyboard.keyPress(KEYS.I);
        expect(
          GlobalTestState.renderResult.container.querySelector(
            ".excalidraw-eye-dropper-backdrop",
          ),
        ).toBeNull();
      } finally {
        getImageDataSpy.mockRestore();
      }
    });

    it("CommandPalette hides mutating commands on locked selections and in viewModeEnabled while keeping read-only copy and copyStyles", async () => {
      await render(
        <Excalidraw handleKeyboardGlobally={true}>
          <CommandPalette />
        </Excalidraw>,
      );

      const lockedRect = API.createElement({
        type: "rectangle",
        id: "cp-locked-rect",
        x: 20,
        y: 20,
        width: 100,
        height: 100,
        locked: true,
      });

      API.setElements([lockedRect]);
      API.setSelectedElements([h.scene.getNonDeletedElement(lockedRect.id)!]);

      // 1. Open CommandPalette with locked element selected
      API.setAppState({ openDialog: { name: "commandPalette" } });
      const labelsForLocked = await waitFor(() => {
        const items = Array.from(
          h.app.ownerDocument.querySelectorAll(".command-item .name"),
        ).map((el) => el.textContent?.trim() ?? "");
        expect(items.length).toBeGreaterThan(0);
        return items;
      });

      expect(labelsForLocked).toContain(t("labels.copy"));
      expect(labelsForLocked).toContain(t("labels.copyStyles"));
      expect(labelsForLocked).not.toContain(t("labels.cut"));
      expect(labelsForLocked).not.toContain(t("labels.pasteStyles"));
      expect(labelsForLocked).not.toContain(t("labels.delete"));
      expect(labelsForLocked).not.toContain(t("labels.flipHorizontal"));
      expect(labelsForLocked).not.toContain(t("labels.sendBackward"));
      expect(labelsForLocked).not.toContain(t("labels.changeStroke"));
      expect(labelsForLocked).not.toContain(t("labels.changeBackground"));

      // 2. Re-open CommandPalette in viewModeEnabled with an element selected
      API.setAppState({ openDialog: null, viewModeEnabled: true });
      const unlockedRect = API.createElement({
        type: "rectangle",
        id: "cp-unlocked-rect",
        x: 160,
        y: 20,
        width: 100,
        height: 100,
        locked: false,
      });
      API.setElements([unlockedRect]);
      API.setSelectedElements([h.scene.getNonDeletedElement(unlockedRect.id)!]);
      API.setAppState({
        openDialog: { name: "commandPalette" },
      });

      const labelsForViewMode = await waitFor(() => {
        const items = Array.from(
          h.app.ownerDocument.querySelectorAll(".command-item .name"),
        ).map((el) => el.textContent?.trim() ?? "");
        expect(items.length).toBeGreaterThan(0);
        return items;
      });

      expect(labelsForViewMode).toContain(t("labels.copy"));
      expect(labelsForViewMode).toContain(t("labels.copyStyles"));
      expect(labelsForViewMode).not.toContain(t("labels.cut"));
      expect(labelsForViewMode).not.toContain(t("labels.pasteStyles"));
      expect(labelsForViewMode).not.toContain(t("labels.delete"));
      expect(labelsForViewMode).not.toContain(t("labels.changeStroke"));
      expect(labelsForViewMode).not.toContain(t("labels.changeBackground"));
    });

    it("getFormValue honors passed cached elements array during FontPicker hover preview instead of reading mutated live scene elements", () => {
      const textEl = API.createElement({
        type: "text",
        id: "fv-hover-text",
        x: 20,
        y: 20,
        width: 80,
        height: 25,
        text: "hello",
        fontFamily: FONT_FAMILY.Excalifont,
      });

      API.setElements([textEl]);
      API.setSelectedElements([h.scene.getNonDeletedElement(textEl.id)!]);

      // Snapshot pre-hover element into a separate array (as FontPicker does)
      const cachedSnapshot = [{ ...h.scene.getNonDeletedElement(textEl.id)! }];

      // Simulate hover preview mutating the live scene element to Helvetica
      const liveText = h.scene.getNonDeletedElement(textEl.id);
      if (!liveText || !isTextElement(liveText)) {
        throw new Error("expected live text element");
      }
      API.updateElement(liveText, {
        fontFamily: FONT_FAMILY.Helvetica,
      });
      expect(liveText.fontFamily).toBe(FONT_FAMILY.Helvetica);

      // getFormValue passed cachedSnapshot MUST return pre-hover Excalifont
      const resolvedFontFamily = getFormValue(
        cachedSnapshot,
        h.app,
        (el) => (isTextElement(el) ? el.fontFamily : null),
        isTextElement,
        null,
      );
      expect(resolvedFontFamily).toBe(FONT_FAMILY.Excalifont);
    });

    it("keeps unlocked sticky note ink synced with its locked label on actionChangeStrokeColor (no-op) and actionPasteStyles (preserves strokeColor)", () => {
      const sourceRect = API.createElement({
        type: "rectangle",
        id: "sn-asym-src",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        strokeColor: "#2f9e44",
        backgroundColor: "#a5d8ff",
      });
      const unlockedNote = API.createElement({
        type: "stickynote",
        id: "sn-asym-note",
        x: 160,
        y: 0,
        width: 180,
        height: 180,
        strokeColor: "#1971c2",
        backgroundColor: "#ffec99",
        locked: false,
      });
      const lockedLabel = API.createElement({
        type: "text",
        id: "sn-asym-locked-label",
        x: 170,
        y: 10,
        width: 120,
        height: 30,
        text: "sticky",
        strokeColor: "#1971c2",
        containerId: unlockedNote.id,
        locked: true,
      });
      const unlockedNoteWithLabel = {
        ...unlockedNote,
        boundElements: [{ id: lockedLabel.id, type: "text" as const }],
      };

      API.updateScene({
        elements: [sourceRect, unlockedNoteWithLabel, lockedLabel],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      // 1. actionChangeStrokeColor on unlockedNote with lockedLabel is a complete no-op
      API.setSelectedElements([h.scene.getNonDeletedElement(unlockedNote.id)!]);
      const noteVersionBefore = h.scene.getNonDeletedElement(
        unlockedNote.id,
      )!.version;
      const labelVersionBefore = h.scene.getNonDeletedElement(
        lockedLabel.id,
      )!.version;
      const stickyStrokeDefaultBefore =
        h.state.currentItemStickynoteStrokeColor;
      const undoLenBefore = API.getUndoStack().length;

      act(() => {
        h.app.actionManager.executeAction(actionChangeStrokeColor, "ui", {
          color: "#e03131",
        });
      });

      expect(API.getElement(unlockedNote).strokeColor).toBe("#1971c2");
      expect(API.getElement(lockedLabel).strokeColor).toBe("#1971c2");
      expect(API.getElement(unlockedNote).version).toBe(noteVersionBefore);
      expect(API.getElement(lockedLabel).version).toBe(labelVersionBefore);
      expect(h.state.currentItemStickynoteStrokeColor).toBe(
        stickyStrokeDefaultBefore,
      );
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // 2. actionPasteStyles pastes backgroundColor onto unlockedNote while preserving strokeColor synced with lockedLabel
      API.setSelectedElements([h.scene.getNonDeletedElement(sourceRect.id)!]);
      API.executeAction(actionCopyStyles);
      API.setSelectedElements([h.scene.getNonDeletedElement(unlockedNote.id)!]);
      API.executeAction(actionPasteStyles);

      expect(API.getElement(unlockedNote).backgroundColor).toBe("#a5d8ff");
      expect(API.getElement(unlockedNote).strokeColor).toBe("#1971c2");
      expect(API.getElement(lockedLabel).strokeColor).toBe("#1971c2");
      expect(API.getElement(lockedLabel).version).toBe(labelVersionBefore);
    });

    it("blocks text property actions on an unlocked container with locked bound text without overwriting currentItem* or polluting Undo", () => {
      const unlockedRect = API.createElement({
        type: "rectangle",
        id: "asym-txt-rect",
        x: 20,
        y: 20,
        width: 140,
        height: 90,
        locked: false,
      });
      const lockedBoundText = API.createElement({
        type: "text",
        id: "asym-txt-locked",
        x: 40,
        y: 40,
        width: 80,
        height: 25,
        text: "locked",
        fontSize: FONT_SIZES.md,
        fontFamily: FONT_FAMILY.Excalifont,
        textAlign: "left",
        verticalAlign: VERTICAL_ALIGN.MIDDLE,
        containerId: unlockedRect.id,
        locked: true,
      });
      const unlockedRectWithText = {
        ...unlockedRect,
        boundElements: [{ id: lockedBoundText.id, type: "text" as const }],
      };

      API.updateScene({
        elements: [unlockedRectWithText, lockedBoundText],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      API.setSelectedElements([h.scene.getNonDeletedElement(unlockedRect.id)!]);

      const rectVersionBefore = h.scene.getNonDeletedElement(
        unlockedRect.id,
      )!.version;
      const textVersionBefore = h.scene.getNonDeletedElement(
        lockedBoundText.id,
      )!.version;
      const defaultFontSizeBefore = h.state.currentItemFontSize;
      const defaultFontFamilyBefore = h.state.currentItemFontFamily;
      const defaultTextAlignBefore = h.state.currentItemTextAlign;
      const undoLenBefore = API.getUndoStack().length;

      act(() => {
        h.app.actionManager.executeAction(
          actionChangeFontSize,
          "ui",
          FONT_SIZES.xl,
        );
        h.app.actionManager.executeAction(actionIncreaseFontSize, "keyboard");
        h.app.actionManager.executeAction(actionDecreaseFontSize, "keyboard");
        h.app.actionManager.executeAction(actionChangeFontFamily, "ui", {
          currentItemFontFamily: FONT_FAMILY.Helvetica,
          currentHoveredFontFamily: null,
        });
        h.app.actionManager.executeAction(actionChangeTextAlign, "ui", "right");
        h.app.actionManager.executeAction(
          actionChangeVerticalAlign,
          "ui",
          VERTICAL_ALIGN.BOTTOM,
        );
      });

      const liveText = h.scene.getNonDeletedElement(lockedBoundText.id);
      if (!liveText || !isTextElement(liveText)) {
        throw new Error("Expected locked bound text");
      }
      expect(liveText.fontSize).toBe(FONT_SIZES.md);
      expect(liveText.fontFamily).toBe(FONT_FAMILY.Excalifont);
      expect(liveText.textAlign).toBe("left");
      expect(liveText.verticalAlign).toBe(VERTICAL_ALIGN.MIDDLE);
      expect(liveText.version).toBe(textVersionBefore);
      expect(API.getElement(unlockedRect).version).toBe(rectVersionBefore);
      expect(h.state.currentItemFontSize).toBe(defaultFontSizeBefore);
      expect(h.state.currentItemFontFamily).toBe(defaultFontFamilyBefore);
      expect(h.state.currentItemTextAlign).toBe(defaultTextAlignBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);
    });
  });

  describe("structural actions, wrap, group, align/distribute, shape switch, flowchart & linear duplicate-points (#91b-2)", () => {
    it("actionUnbindText blocks locked containers, unlocked containers with locked bound text, and containers in locked frames, while unbinding only unlocked containers on mixed selections", () => {
      const lockedRect = API.createElement({
        type: "rectangle",
        id: "ub-locked-rect",
        x: 0,
        y: 0,
        width: 140,
        height: 80,
        locked: true,
        boundElements: [{ id: "ub-locked-rect-txt", type: "text" }],
      });
      const lockedRectText = API.createElement({
        type: "text",
        id: "ub-locked-rect-txt",
        x: 20,
        y: 25,
        text: "locked rect",
        containerId: lockedRect.id,
        locked: true,
      });

      const unlockedRectWithLockedText = API.createElement({
        type: "rectangle",
        id: "ub-asym-rect",
        x: 200,
        y: 0,
        width: 140,
        height: 80,
        locked: false,
        boundElements: [{ id: "ub-asym-txt", type: "text" }],
      });
      const lockedBoundText = API.createElement({
        type: "text",
        id: "ub-asym-txt",
        x: 220,
        y: 25,
        text: "locked text",
        containerId: unlockedRectWithLockedText.id,
        locked: true,
      });

      const lockedFrame = API.createElement({
        type: "frame",
        id: "ub-locked-frame",
        x: 380,
        y: -20,
        width: 200,
        height: 140,
        locked: true,
      });
      const framedRect = API.createElement({
        type: "rectangle",
        id: "ub-framed-rect",
        x: 400,
        y: 0,
        width: 140,
        height: 80,
        frameId: lockedFrame.id,
        locked: false,
        boundElements: [{ id: "ub-framed-txt", type: "text" }],
      });
      const framedText = API.createElement({
        type: "text",
        id: "ub-framed-txt",
        x: 420,
        y: 25,
        text: "framed text",
        containerId: framedRect.id,
        frameId: lockedFrame.id,
        locked: false,
      });

      const unlockedRect = API.createElement({
        type: "rectangle",
        id: "ub-unlocked-rect",
        x: 0,
        y: 160,
        width: 140,
        height: 80,
        locked: false,
        boundElements: [{ id: "ub-unlocked-txt", type: "text" }],
      });
      const unlockedText = API.createElement({
        type: "text",
        id: "ub-unlocked-txt",
        x: 20,
        y: 185,
        text: "unlocked",
        containerId: unlockedRect.id,
        locked: false,
      });

      API.updateScene({
        elements: [
          lockedRect,
          lockedRectText,
          unlockedRectWithLockedText,
          lockedBoundText,
          framedRect,
          framedText,
          lockedFrame,
          unlockedRect,
          unlockedText,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const undoLenBefore = API.getUndoStack().length;

      for (const [containerId, textId] of [
        [lockedRect.id, lockedRectText.id],
        [unlockedRectWithLockedText.id, lockedBoundText.id],
        [framedRect.id, framedText.id],
      ] as const) {
        const container = h.scene.getNonDeletedElement(containerId)!;
        const text = h.scene.getNonDeletedElement(textId)!;
        const containerVersionBefore = container.version;
        const textVersionBefore = text.version;

        API.setSelectedElements([container]);
        expect(h.app.actionManager.isActionEnabled(actionUnbindText)).toBe(
          false,
        );
        act(() => {
          h.app.actionManager.executeAction(actionUnbindText, "api");
        });

        const afterContainer = h.scene.getNonDeletedElement(containerId)!;
        const afterText = h.scene.getNonDeletedElement(textId);
        if (!afterText || !isTextElement(afterText)) {
          throw new Error("Expected bound text");
        }
        expect(afterText.containerId).toBe(containerId);
        expect(afterContainer.version).toBe(containerVersionBefore);
        expect(afterText.version).toBe(textVersionBefore);
        expect(API.getUndoStack().length).toBe(undoLenBefore);
      }

      // Mixed selection [unlockedRect, lockedRect]: unbinds ONLY unlockedRect
      const lockedRectVersionBefore = h.scene.getNonDeletedElement(
        lockedRect.id,
      )!.version;
      const lockedTextVersionBefore = h.scene.getNonDeletedElement(
        lockedRectText.id,
      )!.version;
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedRect.id)!,
        h.scene.getNonDeletedElement(lockedRect.id)!,
      ]);
      expect(h.app.actionManager.isActionEnabled(actionUnbindText)).toBe(true);
      act(() => {
        h.app.actionManager.executeAction(actionUnbindText, "api");
      });

      const afterUnlockedText = h.scene.getNonDeletedElement(unlockedText.id);
      const afterLockedText = h.scene.getNonDeletedElement(lockedRectText.id);
      if (
        !afterUnlockedText ||
        !isTextElement(afterUnlockedText) ||
        !afterLockedText ||
        !isTextElement(afterLockedText)
      ) {
        throw new Error("Expected text elements");
      }
      expect(afterUnlockedText.containerId).toBeNull();
      expect(afterLockedText.containerId).toBe(lockedRect.id);
      expect(afterLockedText.version).toBe(lockedTextVersionBefore);
      expect(h.scene.getNonDeletedElement(lockedRect.id)!.version).toBe(
        lockedRectVersionBefore,
      );
    });

    it("actionBindText rejects when either text or container is locked or in a locked frame", () => {
      const unlockedRect = API.createElement({
        type: "rectangle",
        id: "bt-unlocked-rect",
        x: 0,
        y: 0,
        width: 140,
        height: 80,
      });
      const lockedRect = API.createElement({
        type: "rectangle",
        id: "bt-locked-rect",
        x: 200,
        y: 0,
        width: 140,
        height: 80,
        locked: true,
      });
      const unlockedText = API.createElement({
        type: "text",
        id: "bt-unlocked-txt",
        x: 20,
        y: 120,
        text: "hello",
      });
      const lockedText = API.createElement({
        type: "text",
        id: "bt-locked-txt",
        x: 200,
        y: 120,
        text: "locked",
        locked: true,
      });
      const lockedFrame = API.createElement({
        type: "frame",
        id: "bt-locked-frame",
        x: 400,
        y: 0,
        width: 200,
        height: 160,
        locked: true,
      });
      const framedText = API.createElement({
        type: "text",
        id: "bt-framed-txt",
        x: 420,
        y: 40,
        text: "framed",
        frameId: lockedFrame.id,
      });

      API.updateScene({
        elements: [
          unlockedRect,
          lockedRect,
          unlockedText,
          lockedText,
          framedText,
          lockedFrame,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const undoLenBefore = API.getUndoStack().length;
      for (const [textId, rectId] of [
        [lockedText.id, unlockedRect.id],
        [unlockedText.id, lockedRect.id],
        [framedText.id, unlockedRect.id],
      ] as const) {
        const textEl = h.scene.getNonDeletedElement(textId)!;
        const rectEl = h.scene.getNonDeletedElement(rectId)!;
        const textVerBefore = textEl.version;
        const rectVerBefore = rectEl.version;

        API.setSelectedElements([textEl, rectEl]);
        expect(h.app.actionManager.isActionEnabled(actionBindText)).toBe(false);
        act(() => {
          h.app.actionManager.executeAction(actionBindText, "api");
        });

        const textAfter = h.scene.getNonDeletedElement(textId);
        if (!textAfter || !isTextElement(textAfter)) {
          throw new Error("Expected text");
        }
        expect(textAfter.containerId).toBeNull();
        expect(textAfter.version).toBe(textVerBefore);
        expect(h.scene.getNonDeletedElement(rectId)!.version).toBe(
          rectVerBefore,
        );
        expect(API.getUndoStack().length).toBe(undoLenBefore);
      }
    });

    it("actionWrapTextInContainer blocks locked free texts and wraps only unlocked texts on mixed selections", () => {
      const lockedText = API.createElement({
        type: "text",
        id: "wt-locked-txt",
        x: 20,
        y: 20,
        text: "locked",
        locked: true,
      });
      const lockedFrame = API.createElement({
        type: "frame",
        id: "wt-locked-frame",
        x: 200,
        y: 0,
        width: 200,
        height: 140,
        locked: true,
      });
      const framedText = API.createElement({
        type: "text",
        id: "wt-framed-txt",
        x: 220,
        y: 40,
        text: "framed",
        frameId: lockedFrame.id,
      });
      const unlockedText = API.createElement({
        type: "text",
        id: "wt-unlocked-txt",
        x: 20,
        y: 160,
        text: "free",
      });

      API.updateScene({
        elements: [lockedText, framedText, lockedFrame, unlockedText],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const undoLenBefore = API.getUndoStack().length;
      const countBefore = h.elements.filter((el) => !el.isDeleted).length;

      for (const id of [lockedText.id, framedText.id]) {
        const el = h.scene.getNonDeletedElement(id)!;
        const verBefore = el.version;
        API.setSelectedElements([el]);
        expect(
          h.app.actionManager.isActionEnabled(actionWrapTextInContainer),
        ).toBe(false);
        act(() => {
          h.app.actionManager.executeAction(actionWrapTextInContainer, "api");
        });
        expect(h.elements.filter((e) => !e.isDeleted)).toHaveLength(
          countBefore,
        );
        expect(h.scene.getNonDeletedElement(id)!.version).toBe(verBefore);
        expect(API.getUndoStack().length).toBe(undoLenBefore);
      }

      // Mixed [unlockedText, lockedText]: wraps ONLY unlockedText
      const lockedVerBefore = h.scene.getNonDeletedElement(
        lockedText.id,
      )!.version;
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedText.id)!,
        h.scene.getNonDeletedElement(lockedText.id)!,
      ]);
      expect(
        h.app.actionManager.isActionEnabled(actionWrapTextInContainer),
      ).toBe(true);
      act(() => {
        h.app.actionManager.executeAction(actionWrapTextInContainer, "api");
      });

      const unlockedAfter = h.scene.getNonDeletedElement(unlockedText.id);
      const lockedAfter = h.scene.getNonDeletedElement(lockedText.id);
      if (
        !unlockedAfter ||
        !isTextElement(unlockedAfter) ||
        !lockedAfter ||
        !isTextElement(lockedAfter)
      ) {
        throw new Error("Expected texts");
      }
      expect(unlockedAfter.containerId).not.toBeNull();
      expect(lockedAfter.containerId).toBeNull();
      expect(lockedAfter.version).toBe(lockedVerBefore);
    });

    it("actionTextAutoResize blocks locked free texts and texts in locked frames via predicate, perform (both selection and explicit target), and Alt+W shortcut", () => {
      const lockedText = {
        ...API.createElement({
          type: "text",
          id: "ar-locked-txt",
          x: 20,
          y: 20,
          width: 80,
          text: "locked auto resize text",
          locked: true,
        }),
        autoResize: false,
      };
      const lockedFrame = API.createElement({
        type: "frame",
        id: "ar-locked-frame",
        x: 200,
        y: 0,
        width: 200,
        height: 140,
        locked: true,
      });
      const framedText = {
        ...API.createElement({
          type: "text",
          id: "ar-framed-txt",
          x: 220,
          y: 40,
          width: 80,
          text: "framed auto resize text",
          frameId: lockedFrame.id,
        }),
        autoResize: false,
      };

      API.updateScene({
        elements: [lockedText, framedText, lockedFrame],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const undoLenBefore = API.getUndoStack().length;

      for (const id of [lockedText.id, framedText.id]) {
        const el = h.scene.getNonDeletedElement(id)!;
        if (!isTextElement(el)) {
          throw new Error("Expected text");
        }
        expect(el.autoResize).toBe(false);
        const verBefore = el.version;

        API.setSelectedElements([el]);
        expect(h.app.actionManager.isActionEnabled(actionTextAutoResize)).toBe(
          false,
        );

        act(() => {
          h.app.actionManager.executeAction(actionTextAutoResize, "api");
          h.app.actionManager.executeAction(actionTextAutoResize, "api", el);
        });
        Keyboard.withModifierKeys({ alt: true }, () => {
          Keyboard.keyPress(KEYS.W);
        });

        const after = h.scene.getNonDeletedElement(id);
        if (!after || !isTextElement(after)) {
          throw new Error("Expected text");
        }
        expect(after.autoResize).toBe(false);
        expect(after.version).toBe(verBefore);
        expect(API.getUndoStack().length).toBe(undoLenBefore);
      }
    });

    it("actionToggleWrap (W) blocks locked bound containers, locked text+container bind, locked free texts, locked frames, and unlocked frames containing locked children", () => {
      const lockedLabeledRect = API.createElement({
        type: "rectangle",
        id: "tw-locked-labeled",
        x: 0,
        y: 0,
        width: 140,
        height: 80,
        locked: true,
        boundElements: [{ id: "tw-locked-labeled-txt", type: "text" }],
      });
      const lockedLabeledTxt = API.createElement({
        type: "text",
        id: "tw-locked-labeled-txt",
        x: 20,
        y: 25,
        text: "locked",
        containerId: lockedLabeledRect.id,
        locked: true,
      });
      const unlockedRect = API.createElement({
        type: "rectangle",
        id: "tw-unlocked-rect",
        x: 200,
        y: 0,
        width: 140,
        height: 80,
      });
      const lockedFreeText = API.createElement({
        type: "text",
        id: "tw-locked-free-txt",
        x: 200,
        y: 120,
        text: "locked free",
        locked: true,
      });
      const lockedFrame = API.createElement({
        type: "frame",
        id: "tw-locked-frame",
        x: 400,
        y: 0,
        width: 200,
        height: 160,
        locked: true,
      });
      const childInLockedFrame = API.createElement({
        type: "rectangle",
        id: "tw-child-in-locked-frame",
        x: 420,
        y: 20,
        width: 80,
        height: 60,
        frameId: lockedFrame.id,
      });
      const unlockedFrame = API.createElement({
        type: "frame",
        id: "tw-unlocked-frame",
        x: 0,
        y: 220,
        width: 240,
        height: 160,
        locked: false,
      });
      const lockedChildInUnlockedFrame = API.createElement({
        type: "rectangle",
        id: "tw-locked-child",
        x: 20,
        y: 240,
        width: 80,
        height: 60,
        frameId: unlockedFrame.id,
        locked: true,
      });

      API.updateScene({
        elements: [
          lockedLabeledRect,
          lockedLabeledTxt,
          unlockedRect,
          lockedFreeText,
          childInLockedFrame,
          lockedFrame,
          lockedChildInUnlockedFrame,
          unlockedFrame,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const undoLenBefore = API.getUndoStack().length;
      const liveCountBefore = h.elements.filter((el) => !el.isDeleted).length;

      // 1. Locked labeled container
      API.setSelectedElements([
        h.scene.getNonDeletedElement(lockedLabeledRect.id)!,
      ]);
      expect(h.app.actionManager.isActionEnabled(actionToggleWrap)).toBe(false);
      Keyboard.keyPress(KEYS.W);
      const lockedLblAfter = h.scene.getNonDeletedElement(lockedLabeledTxt.id);
      if (!lockedLblAfter || !isTextElement(lockedLblAfter)) {
        throw new Error("Expected bound text");
      }
      expect(lockedLblAfter.containerId).toBe(lockedLabeledRect.id);

      // 2. Bind locked free text + unlocked rect
      API.setSelectedElements([
        h.scene.getNonDeletedElement(lockedFreeText.id)!,
        h.scene.getNonDeletedElement(unlockedRect.id)!,
      ]);
      expect(h.app.actionManager.isActionEnabled(actionToggleWrap)).toBe(false);
      Keyboard.keyPress(KEYS.W);
      const freeTxtAfter = h.scene.getNonDeletedElement(lockedFreeText.id);
      if (!freeTxtAfter || !isTextElement(freeTxtAfter)) {
        throw new Error("Expected text");
      }
      expect(freeTxtAfter.containerId).toBeNull();

      // 3. Wrap locked free text alone
      API.setSelectedElements([
        h.scene.getNonDeletedElement(lockedFreeText.id)!,
      ]);
      expect(h.app.actionManager.isActionEnabled(actionToggleWrap)).toBe(false);
      Keyboard.keyPress(KEYS.W);
      expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(
        liveCountBefore,
      );

      // 4. Unwrap locked frame
      API.setSelectedElements([h.scene.getNonDeletedElement(lockedFrame.id)!]);
      expect(h.app.actionManager.isActionEnabled(actionToggleWrap)).toBe(false);
      Keyboard.keyPress(KEYS.W);
      expect(h.scene.getNonDeletedElement(lockedFrame.id)).not.toBeNull();
      expect(h.scene.getNonDeletedElement(childInLockedFrame.id)!.frameId).toBe(
        lockedFrame.id,
      );

      // 5. Unwrap unlocked frame that has a locked child
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedFrame.id)!,
      ]);
      expect(h.app.actionManager.isActionEnabled(actionToggleWrap)).toBe(false);
      Keyboard.keyPress(KEYS.W);
      expect(h.scene.getNonDeletedElement(unlockedFrame.id)).not.toBeNull();
      expect(
        h.scene.getNonDeletedElement(lockedChildInUnlockedFrame.id)!.frameId,
      ).toBe(unlockedFrame.id);
      expect(API.getUndoStack().length).toBe(undoLenBefore);
    });

    it("actionGroup atomically rejects mixed locked selections and unlocked frames containing locked children, and actionUngroup preserves frameId on locked bound arrows", () => {
      // Part A: actionGroup on mixed [unlockedRect, lockedRect] and [unlockedFrameWithLockedChild, unlockedRect]
      const unlockedA = API.createElement({
        type: "rectangle",
        id: "grp-unlocked-a",
        x: 0,
        y: 0,
        width: 80,
        height: 60,
      });
      const lockedB = API.createElement({
        type: "rectangle",
        id: "grp-locked-b",
        x: 100,
        y: 0,
        width: 80,
        height: 60,
        locked: true,
      });
      const unlockedFrame = API.createElement({
        type: "frame",
        id: "grp-unlocked-frame",
        x: 220,
        y: 0,
        width: 180,
        height: 140,
      });
      const lockedFrameChild = API.createElement({
        type: "rectangle",
        id: "grp-locked-child",
        x: 240,
        y: 20,
        width: 60,
        height: 50,
        frameId: unlockedFrame.id,
        locked: true,
      });

      API.updateScene({
        elements: [unlockedA, lockedB, lockedFrameChild, unlockedFrame],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const orderBefore = h.elements.map((el) => el.id);
      const undoLenBefore = API.getUndoStack().length;

      // Mixed [unlockedA, lockedB]
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedA.id)!,
        h.scene.getNonDeletedElement(lockedB.id)!,
      ]);
      expect(h.app.actionManager.isActionEnabled(actionGroup)).toBe(false);
      Keyboard.withModifierKeys({ ctrl: true }, () => {
        Keyboard.keyPress(KEYS.G);
      });
      expect(h.scene.getNonDeletedElement(unlockedA.id)!.groupIds).toEqual([]);
      expect(h.scene.getNonDeletedElement(lockedB.id)!.groupIds).toEqual([]);
      expect(h.elements.map((el) => el.id)).toEqual(orderBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // Unlocked frame containing locked child + unlockedA
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedFrame.id)!,
        h.scene.getNonDeletedElement(unlockedA.id)!,
      ]);
      expect(h.app.actionManager.isActionEnabled(actionGroup)).toBe(false);
      act(() => {
        h.app.actionManager.executeAction(actionGroup, "api");
      });
      expect(h.scene.getNonDeletedElement(unlockedFrame.id)!.groupIds).toEqual(
        [],
      );
      expect(h.scene.getNonDeletedElement(unlockedA.id)!.groupIds).toEqual([]);
      expect(h.elements.map((el) => el.id)).toEqual(orderBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // Part B: actionUngroup preserves frameId on a locked arrow bound to an ungrouped node leaving its frame
      const frame = API.createElement({
        type: "frame",
        id: "ug-frame",
        x: 0,
        y: 0,
        width: 200,
        height: 200,
      });
      const nodeInside = API.createElement({
        type: "rectangle",
        id: "ug-inside",
        x: 20,
        y: 20,
        width: 60,
        height: 60,
        frameId: frame.id,
        groupIds: ["ug-g1"],
      });
      const nodeOutside = API.createElement({
        type: "rectangle",
        id: "ug-outside",
        x: 400,
        y: 20,
        width: 60,
        height: 60,
        frameId: frame.id,
        groupIds: ["ug-g1"],
        boundElements: [{ id: "ug-locked-arrow", type: "arrow" }],
      });
      const lockedArrow = API.createElement({
        type: "arrow",
        id: "ug-locked-arrow",
        x: 320,
        y: 50,
        width: 80,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 0)],
        frameId: frame.id,
        locked: true,
        endBinding: {
          elementId: nodeOutside.id,
          fixedPoint: [0, 0.5],
          mode: "orbit",
        },
        boundElements: [{ id: "ug-locked-arrow-lbl", type: "text" }],
      });
      const lockedArrowLabel = API.createElement({
        type: "text",
        id: "ug-locked-arrow-lbl",
        x: 340,
        y: 40,
        text: "locked lbl",
        containerId: lockedArrow.id,
        frameId: frame.id,
        locked: true,
      });

      API.updateScene({
        elements: [
          nodeInside,
          nodeOutside,
          lockedArrow,
          lockedArrowLabel,
          frame,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      API.setAppState({
        selectedElementIds: { [nodeInside.id]: true, [nodeOutside.id]: true },
        selectedGroupIds: { "ug-g1": true },
      });

      const arrowVersionBefore = h.scene.getNonDeletedElement(
        lockedArrow.id,
      )!.version;
      const labelVersionBefore = h.scene.getNonDeletedElement(
        lockedArrowLabel.id,
      )!.version;

      act(() => {
        h.app.actionManager.executeAction(actionUngroup, "api");
      });

      // nodeOutside left the frame, but lockedArrow and its label must stay in frame untouched
      expect(h.scene.getNonDeletedElement(nodeOutside.id)!.frameId).toBeNull();
      expect(h.scene.getNonDeletedElement(lockedArrow.id)!.frameId).toBe(
        frame.id,
      );
      expect(h.scene.getNonDeletedElement(lockedArrow.id)!.version).toBe(
        arrowVersionBefore,
      );
      expect(h.scene.getNonDeletedElement(lockedArrowLabel.id)!.frameId).toBe(
        frame.id,
      );
      expect(h.scene.getNonDeletedElement(lockedArrowLabel.id)!.version).toBe(
        labelVersionBefore,
      );
    });

    it("actionAlign* and actionDistribute* (plus shapeActionPredicates.distribute and direct alignElements/distributeElements) atomically reject locked or mixed selections", () => {
      const r1 = API.createElement({
        type: "rectangle",
        id: "ad-r1",
        x: 0,
        y: 0,
        width: 60,
        height: 60,
      });
      const r2 = API.createElement({
        type: "rectangle",
        id: "ad-r2",
        x: 150,
        y: 80,
        width: 60,
        height: 60,
      });
      const lockedR3 = API.createElement({
        type: "rectangle",
        id: "ad-locked-r3",
        x: 400,
        y: 200,
        width: 60,
        height: 60,
        locked: true,
      });
      const r4WithLockedText = API.createElement({
        type: "rectangle",
        id: "ad-r4-asym",
        x: 600,
        y: 300,
        width: 100,
        height: 60,
        boundElements: [{ id: "ad-r4-locked-txt", type: "text" }],
      });
      const lockedTextOnR4 = API.createElement({
        type: "text",
        id: "ad-r4-locked-txt",
        x: 620,
        y: 320,
        text: "locked",
        containerId: r4WithLockedText.id,
        locked: true,
      });

      API.updateScene({
        elements: [r1, r2, lockedR3, r4WithLockedText, lockedTextOnR4],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const undoLenBefore = API.getUndoStack().length;

      // 1. Mixed [r1, r2, lockedR3]: all align + distribute actions disabled and no-op
      API.setSelectedElements([
        h.scene.getNonDeletedElement(r1.id)!,
        h.scene.getNonDeletedElement(r2.id)!,
        h.scene.getNonDeletedElement(lockedR3.id)!,
      ]);

      const elementsMap = h.scene.getNonDeletedElementsMap();
      const predicates = getShapeActionPredicates(
        h.state,
        [
          h.scene.getNonDeletedElement(r1.id)!,
          h.scene.getNonDeletedElement(r2.id)!,
        ],
        elementsMap,
        h.app,
      );
      expect(predicates.align).toBe(false);
      expect(predicates.distribute).toBe(false);

      const alignActions = [
        actionAlignTop,
        actionAlignBottom,
        actionAlignLeft,
        actionAlignRight,
        actionAlignVerticallyCentered,
        actionAlignHorizontallyCentered,
      ];
      for (const action of alignActions) {
        expect(h.app.actionManager.isActionEnabled(action)).toBe(false);
        act(() => {
          h.app.actionManager.executeAction(action, "api");
        });
      }
      for (const action of [distributeHorizontally, distributeVertically]) {
        expect(h.app.actionManager.isActionEnabled(action)).toBe(false);
        act(() => {
          h.app.actionManager.executeAction(action, "api");
        });
      }

      expect(h.scene.getNonDeletedElement(r1.id)).toMatchObject({ x: 0, y: 0 });
      expect(h.scene.getNonDeletedElement(r2.id)).toMatchObject({
        x: 150,
        y: 80,
      });
      expect(h.scene.getNonDeletedElement(lockedR3.id)).toMatchObject({
        x: 400,
        y: 200,
      });
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // 2. Mixed [r1, r2, r4WithLockedText] (unlocked container whose bound text is locked)
      API.setSelectedElements([
        h.scene.getNonDeletedElement(r1.id)!,
        h.scene.getNonDeletedElement(r2.id)!,
        h.scene.getNonDeletedElement(r4WithLockedText.id)!,
      ]);
      expect(h.app.actionManager.isActionEnabled(actionAlignLeft)).toBe(false);
      expect(h.app.actionManager.isActionEnabled(distributeHorizontally)).toBe(
        false,
      );
      expect(
        getShapeActionPredicates(
          h.state,
          [
            h.scene.getNonDeletedElement(r1.id)!,
            h.scene.getNonDeletedElement(r2.id)!,
            h.scene.getNonDeletedElement(r4WithLockedText.id)!,
          ],
          h.scene.getNonDeletedElementsMap(),
          h.app,
        ).distribute,
      ).toBe(false);

      // 3. Direct @excalidraw/element defense-in-depth: alignElements & distributeElements never mutate locked elements
      const lockedR3Before = h.scene.getNonDeletedElement(lockedR3.id)!;
      const lockedR3VersionBefore = lockedR3Before.version;
      act(() => {
        alignElements(
          [
            h.scene.getNonDeletedElement(r1.id)!,
            h.scene.getNonDeletedElement(lockedR3.id)!,
          ],
          { axis: "x", position: "start" },
          h.scene,
          h.state,
          h.app.renderEnvironment,
        );
      });
      expect(h.scene.getNonDeletedElement(lockedR3.id)).toMatchObject({
        x: 400,
        y: 200,
        version: lockedR3VersionBefore,
      });

      act(() => {
        distributeElements(
          [
            h.scene.getNonDeletedElement(r1.id)!,
            h.scene.getNonDeletedElement(r2.id)!,
            h.scene.getNonDeletedElement(lockedR3.id)!,
          ],
          h.scene.getNonDeletedElementsMap(),
          { space: "between", axis: "x" },
          h.state,
          h.scene,
          h.app.renderEnvironment,
        );
      });
      expect(h.scene.getNonDeletedElement(lockedR3.id)).toMatchObject({
        x: 400,
        y: 200,
        version: lockedR3VersionBefore,
      });
    });

    it("ConvertElementTypePopup, actionToggleShapeSwitch, Tab shortcut, and CommandPalette shapeSwitch check selected elements and block locked elements and locked bound text", async () => {
      await render(
        <Excalidraw handleKeyboardGlobally={true}>
          <CommandPalette />
        </Excalidraw>,
      );

      const unlockedRect = API.createElement({
        type: "rectangle",
        id: "ss-unlocked-rect",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
      });
      const lockedRect = API.createElement({
        type: "rectangle",
        id: "ss-locked-rect",
        x: 150,
        y: 0,
        width: 100,
        height: 80,
        locked: true,
      });
      const rectWithLockedText = API.createElement({
        type: "rectangle",
        id: "ss-asym-rect",
        x: 300,
        y: 0,
        width: 120,
        height: 80,
        boundElements: [{ id: "ss-asym-txt", type: "text" }],
      });
      const lockedBoundText = API.createElement({
        type: "text",
        id: "ss-asym-txt",
        x: 320,
        y: 25,
        text: "locked",
        containerId: rectWithLockedText.id,
        locked: true,
      });

      API.updateScene({
        elements: [
          unlockedRect,
          lockedRect,
          rectWithLockedText,
          lockedBoundText,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      // 1. With NOTHING selected (even though unlockedRect is on canvas), predicate must be false!
      API.clearSelection();
      expect(h.app.actionManager.isActionEnabled(actionToggleShapeSwitch)).toBe(
        false,
      );

      // 2. With lockedRect selected: predicate false, perform no-op, convertElementTypes false, Tab no-op
      API.setSelectedElements([h.scene.getNonDeletedElement(lockedRect.id)!]);
      const lockedVerBefore = h.scene.getNonDeletedElement(
        lockedRect.id,
      )!.version;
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
      expect(h.scene.getNonDeletedElement(lockedRect.id)!.type).toBe(
        "rectangle",
      );
      expect(h.scene.getNonDeletedElement(lockedRect.id)!.version).toBe(
        lockedVerBefore,
      );

      // Tab shortcut must not open popup or convert lockedRect
      h.app.focusContainer();
      Keyboard.keyPress(KEYS.TAB);
      Keyboard.keyPress(KEYS.TAB);
      expect(editorJotaiStore.get(convertElementTypePopupAtom)).toBeNull();
      expect(h.scene.getNonDeletedElement(lockedRect.id)!.type).toBe(
        "rectangle",
      );

      // CommandPalette hides shapeSwitch on lockedRect
      API.setAppState({ openDialog: { name: "commandPalette" } });
      const labelsForLocked = await waitFor(() => {
        const items = Array.from(
          h.app.ownerDocument.querySelectorAll(".command-item .name"),
        ).map((el) => el.textContent?.trim() ?? "");
        expect(items.length).toBeGreaterThan(0);
        return items;
      });
      expect(labelsForLocked).not.toContain(t("labels.shapeSwitch"));
      API.setAppState({ openDialog: null });

      // 3. Unlocked rectangle with locked bound text: also blocked
      API.setSelectedElements([
        h.scene.getNonDeletedElement(rectWithLockedText.id)!,
      ]);
      expect(h.app.actionManager.isActionEnabled(actionToggleShapeSwitch)).toBe(
        false,
      );
      expect(
        convertElementTypes(h.app, {
          conversionType: "generic",
          nextType: "diamond",
        }),
      ).toBe(false);
      expect(h.scene.getNonDeletedElement(rectWithLockedText.id)!.type).toBe(
        "rectangle",
      );
    });

    it("App.flowchart (Ctrl+Arrow) blocks creating nodes from locked elements or elements inside locked frames", () => {
      const lockedRect = API.createElement({
        type: "rectangle",
        id: "fc-locked-rect",
        x: 20,
        y: 20,
        width: 100,
        height: 80,
        locked: true,
      });
      const lockedFrame = API.createElement({
        type: "frame",
        id: "fc-locked-frame",
        x: 200,
        y: 0,
        width: 200,
        height: 160,
        locked: true,
      });
      const framedRect = API.createElement({
        type: "rectangle",
        id: "fc-framed-rect",
        x: 220,
        y: 20,
        width: 100,
        height: 80,
        frameId: lockedFrame.id,
      });

      API.updateScene({
        elements: [lockedRect, framedRect, lockedFrame],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const countBefore = h.elements.filter((el) => !el.isDeleted).length;
      const undoLenBefore = API.getUndoStack().length;

      for (const id of [lockedRect.id, framedRect.id]) {
        const el = h.scene.getNonDeletedElement(id)!;
        const verBefore = el.version;
        API.setSelectedElements([el]);

        Keyboard.withModifierKeys({ ctrl: true }, () => {
          Keyboard.keyDown(KEYS.ARROW_RIGHT);
          Keyboard.keyUp(KEYS.ARROW_RIGHT);
        });
        Keyboard.keyUp("Control");

        const after = h.scene.getNonDeletedElement(id)!;
        expect(h.elements.filter((e) => !e.isDeleted)).toHaveLength(
          countBefore,
        );
        expect(after.boundElements).toBeNull();
        expect(after.version).toBe(verBefore);
        expect(API.getUndoStack().length).toBe(undoLenBefore);
      }
    });

    it("actionDuplicateSelection blocks duplicating points in place on a locked linear element in linear edit mode", () => {
      const lockedLine = API.createElement({
        type: "line",
        id: "dup-locked-line",
        x: 20,
        y: 20,
        width: 100,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
        locked: true,
      });

      API.updateScene({
        elements: [lockedLine],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const liveLine = h.scene.getNonDeletedElement(lockedLine.id);
      if (!liveLine || !isLinearElement(liveLine)) {
        throw new Error("Expected linear element");
      }
      const lineVersionBefore = liveLine.version;
      const undoLenBefore = API.getUndoStack().length;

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

      const afterLine = h.scene.getNonDeletedElement(lockedLine.id);
      if (
        !afterLine ||
        !isLinearElement(afterLine) ||
        isArrowElement(afterLine)
      ) {
        throw new Error("Expected line element");
      }
      expect(afterLine.points).toHaveLength(2);
      expect(afterLine.version).toBe(lineVersionBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);
    });

    it("actionDuplicateSelection blocks duplicating points in place on an unlocked arrow with locked bound text in linear edit mode", () => {
      const unlockedArrow = API.createElement({
        type: "arrow",
        id: "dup-asym-arrow",
        x: 20,
        y: 20,
        width: 140,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(140, 0)],
        locked: false,
        boundElements: [{ id: "dup-asym-arrow-txt", type: "text" }],
      });
      const lockedArrowLabel = API.createElement({
        type: "text",
        id: "dup-asym-arrow-txt",
        x: 70,
        y: 10,
        text: "locked label",
        containerId: unlockedArrow.id,
        locked: true,
      });

      API.updateScene({
        elements: [unlockedArrow, lockedArrowLabel],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const liveArrow = h.scene.getNonDeletedElement(unlockedArrow.id);
      if (!liveArrow || !isArrowElement(liveArrow)) {
        throw new Error("Expected arrow element");
      }
      const liveLabel = h.scene.getNonDeletedElement(lockedArrowLabel.id);
      if (!liveLabel || !isTextElement(liveLabel)) {
        throw new Error("Expected text element");
      }
      const arrowVersionBefore = liveArrow.version;
      const labelVersionBefore = liveLabel.version;
      const undoLenBefore = API.getUndoStack().length;

      API.setAppState({
        selectedElementIds: { [liveArrow.id]: true },
        selectedLinearElement: {
          ...new LinearElementEditor(
            liveArrow,
            h.scene.getNonDeletedElementsMap(),
          ),
          isEditing: true,
          selectedPointsIndices: [0],
        },
      });

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection, "api");
      });

      const afterArrow = h.scene.getNonDeletedElement(unlockedArrow.id);
      const afterLabel = h.scene.getNonDeletedElement(lockedArrowLabel.id);
      if (!afterArrow || !isArrowElement(afterArrow)) {
        throw new Error("Expected arrow element");
      }
      if (!afterLabel || !isTextElement(afterLabel)) {
        throw new Error("Expected text element");
      }
      expect(afterArrow.points).toHaveLength(2);
      expect(afterArrow.version).toBe(arrowVersionBefore);
      expect(afterLabel.version).toBe(labelVersionBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);
    });
  });

  describe("frame actions & MagicFrame locking (#94)", () => {
    it("actionRemoveAllElementsFromFrame blocks unlocked frames with locked children or locked bound text, while ignoring deleted locked tombstones", () => {
      // Part A: unlocked frame with an unlocked child and a locked child
      const frameWithLockedChild = API.createElement({
        type: "frame",
        id: "rm94-frame-locked-child",
        x: 0,
        y: 0,
        width: 240,
        height: 160,
        locked: false,
      });
      const unlockedChild = API.createElement({
        type: "rectangle",
        id: "rm94-unlocked-child",
        x: 20,
        y: 20,
        width: 60,
        height: 40,
        frameId: frameWithLockedChild.id,
        locked: false,
      });
      const lockedChild = API.createElement({
        type: "rectangle",
        id: "rm94-locked-child",
        x: 120,
        y: 20,
        width: 60,
        height: 40,
        frameId: frameWithLockedChild.id,
        locked: true,
      });

      // Part B: unlocked frame with an unlocked container whose bound text is locked
      const frameWithLockedLabel = API.createElement({
        type: "frame",
        id: "rm94-frame-locked-label",
        x: 300,
        y: 0,
        width: 240,
        height: 160,
        locked: false,
      });
      const unlockedContainer = API.createElement({
        type: "rectangle",
        id: "rm94-unlocked-container",
        x: 330,
        y: 30,
        width: 120,
        height: 80,
        frameId: frameWithLockedLabel.id,
        locked: false,
        boundElements: [{ id: "rm94-locked-label", type: "text" }],
      });
      const lockedLabel = API.createElement({
        type: "text",
        id: "rm94-locked-label",
        x: 350,
        y: 55,
        text: "locked",
        containerId: unlockedContainer.id,
        frameId: frameWithLockedLabel.id,
        locked: true,
      });

      // Part C: positive control — unlocked frame with unlocked child + deleted locked tombstone
      const frameWithDeletedLocked = API.createElement({
        type: "frame",
        id: "rm94-frame-deleted-locked",
        x: 600,
        y: 0,
        width: 240,
        height: 160,
        locked: false,
      });
      const liveChild = API.createElement({
        type: "rectangle",
        id: "rm94-live-child",
        x: 620,
        y: 20,
        width: 60,
        height: 40,
        frameId: frameWithDeletedLocked.id,
        locked: false,
      });
      const deletedLockedChild = API.createElement({
        type: "rectangle",
        id: "rm94-deleted-locked-child",
        x: 700,
        y: 20,
        width: 60,
        height: 40,
        frameId: frameWithDeletedLocked.id,
        locked: true,
        isDeleted: true,
      });

      API.updateScene({
        elements: [
          unlockedChild,
          lockedChild,
          frameWithLockedChild,
          unlockedContainer,
          lockedLabel,
          frameWithLockedLabel,
          liveChild,
          deletedLockedChild,
          frameWithDeletedLocked,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const undoLenBefore = API.getUndoStack().length;

      // Part A assertions
      API.setSelectedElements([
        h.scene.getNonDeletedElement(frameWithLockedChild.id)!,
      ]);
      const unlockedVerBefore = h.scene.getNonDeletedElement(
        unlockedChild.id,
      )!.version;
      const lockedVerBefore = h.scene.getNonDeletedElement(
        lockedChild.id,
      )!.version;
      expect(
        h.app.actionManager.isActionEnabled(actionRemoveAllElementsFromFrame),
      ).toBe(false);
      act(() => {
        h.app.actionManager.executeAction(
          actionRemoveAllElementsFromFrame,
          "api",
        );
      });
      expect(h.scene.getNonDeletedElement(unlockedChild.id)!.frameId).toBe(
        frameWithLockedChild.id,
      );
      expect(h.scene.getNonDeletedElement(unlockedChild.id)!.version).toBe(
        unlockedVerBefore,
      );
      expect(h.scene.getNonDeletedElement(lockedChild.id)!.frameId).toBe(
        frameWithLockedChild.id,
      );
      expect(h.scene.getNonDeletedElement(lockedChild.id)!.version).toBe(
        lockedVerBefore,
      );
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // Part B assertions
      API.setSelectedElements([
        h.scene.getNonDeletedElement(frameWithLockedLabel.id)!,
      ]);
      const containerVerBefore = h.scene.getNonDeletedElement(
        unlockedContainer.id,
      )!.version;
      const labelVerBefore = h.scene.getNonDeletedElement(
        lockedLabel.id,
      )!.version;
      expect(
        h.app.actionManager.isActionEnabled(actionRemoveAllElementsFromFrame),
      ).toBe(false);
      act(() => {
        h.app.actionManager.executeAction(
          actionRemoveAllElementsFromFrame,
          "api",
        );
      });
      expect(h.scene.getNonDeletedElement(unlockedContainer.id)!.frameId).toBe(
        frameWithLockedLabel.id,
      );
      expect(h.scene.getNonDeletedElement(unlockedContainer.id)!.version).toBe(
        containerVerBefore,
      );
      expect(h.scene.getNonDeletedElement(lockedLabel.id)!.frameId).toBe(
        frameWithLockedLabel.id,
      );
      expect(h.scene.getNonDeletedElement(lockedLabel.id)!.version).toBe(
        labelVerBefore,
      );
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // Part C assertions: deleted locked tombstone does NOT block removing live unlocked children
      API.setSelectedElements([
        h.scene.getNonDeletedElement(frameWithDeletedLocked.id)!,
      ]);
      const deletedVerBefore = h.app.scene.getElement(
        deletedLockedChild.id,
      )!.version;
      expect(
        h.app.actionManager.isActionEnabled(actionRemoveAllElementsFromFrame),
      ).toBe(true);
      act(() => {
        h.app.actionManager.executeAction(
          actionRemoveAllElementsFromFrame,
          "api",
        );
      });
      expect(h.scene.getNonDeletedElement(liveChild.id)!.frameId).toBeNull();
      expect(h.app.scene.getElement(deletedLockedChild.id)!.frameId).toBe(
        frameWithDeletedLocked.id,
      );
      expect(h.app.scene.getElement(deletedLockedChild.id)!.version).toBe(
        deletedVerBefore,
      );
    });

    it("getFrameToUnwrap, unwrapFrame, canWrapElementsInFrame, and actionWrapSelectionInFrame block locked children and locked bound text", () => {
      // 1. Unlocked frame containing an unlocked child + locked child
      const unlockedFrame = API.createElement({
        type: "frame",
        id: "wrap94-frame",
        x: 0,
        y: 0,
        width: 240,
        height: 160,
        locked: false,
      });
      const unlockedChild = API.createElement({
        type: "rectangle",
        id: "wrap94-unlocked-child",
        x: 20,
        y: 20,
        width: 60,
        height: 40,
        frameId: unlockedFrame.id,
        locked: false,
      });
      const lockedChild = API.createElement({
        type: "rectangle",
        id: "wrap94-locked-child",
        x: 110,
        y: 20,
        width: 60,
        height: 40,
        frameId: unlockedFrame.id,
        locked: true,
      });

      // 2. Unlocked frame whose sole child is an unlocked container with locked bound text
      const frameWithLockedBoundText = API.createElement({
        type: "frame",
        id: "wrap94-frame-lbt",
        x: 300,
        y: 0,
        width: 240,
        height: 160,
        locked: false,
      });
      const framedContainer = API.createElement({
        type: "rectangle",
        id: "wrap94-framed-container",
        x: 330,
        y: 30,
        width: 120,
        height: 80,
        frameId: frameWithLockedBoundText.id,
        locked: false,
        boundElements: [{ id: "wrap94-framed-lbt", type: "text" }],
      });
      const framedLockedText = API.createElement({
        type: "text",
        id: "wrap94-framed-lbt",
        x: 350,
        y: 55,
        text: "locked",
        containerId: framedContainer.id,
        frameId: frameWithLockedBoundText.id,
        locked: true,
      });

      // 3. Free unlocked container and arrow with locked bound text
      const freeContainer = API.createElement({
        type: "rectangle",
        id: "wrap94-free-container",
        x: 0,
        y: 260,
        width: 120,
        height: 80,
        locked: false,
        boundElements: [{ id: "wrap94-free-lbt", type: "text" }],
      });
      const freeLockedText = API.createElement({
        type: "text",
        id: "wrap94-free-lbt",
        x: 20,
        y: 285,
        text: "locked",
        containerId: freeContainer.id,
        locked: true,
      });
      const freeArrow = API.createElement({
        type: "arrow",
        id: "wrap94-free-arrow",
        x: 200,
        y: 280,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        locked: false,
        boundElements: [{ id: "wrap94-free-arrow-lbt", type: "text" }],
      });
      const freeArrowLockedText = API.createElement({
        type: "text",
        id: "wrap94-free-arrow-lbt",
        x: 240,
        y: 270,
        text: "locked arrow",
        containerId: freeArrow.id,
        locked: true,
      });

      // 4. Selected unlocked outer rect enclosing a deselected standalone unlocked container with locked bound text
      const outerRect = API.createElement({
        type: "rectangle",
        id: "wrap94-outer",
        x: 500,
        y: 220,
        width: 300,
        height: 200,
        locked: false,
      });
      const innerStandaloneContainer = API.createElement({
        type: "rectangle",
        id: "wrap94-inner-container",
        x: 560,
        y: 260,
        width: 100,
        height: 60,
        locked: false,
        boundElements: [{ id: "wrap94-inner-lbt", type: "text" }],
      });
      const innerLockedText = API.createElement({
        type: "text",
        id: "wrap94-inner-lbt",
        x: 580,
        y: 280,
        text: "stay out",
        containerId: innerStandaloneContainer.id,
        locked: true,
      });

      API.updateScene({
        elements: [
          unlockedChild,
          lockedChild,
          unlockedFrame,
          framedContainer,
          framedLockedText,
          frameWithLockedBoundText,
          freeContainer,
          freeLockedText,
          freeArrow,
          freeArrowLockedText,
          outerRect,
          innerStandaloneContainer,
          innerLockedText,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const elementsMap = h.scene.getNonDeletedElementsMap();
      const liveFrame = h.scene.getNonDeletedElement(unlockedFrame.id);
      const liveFrameLbt = h.scene.getNonDeletedElement(
        frameWithLockedBoundText.id,
      );
      if (
        !liveFrame ||
        !isFrameLikeElement(liveFrame) ||
        !liveFrameLbt ||
        !isFrameLikeElement(liveFrameLbt)
      ) {
        throw new Error("Expected frame elements");
      }

      const undoLenBefore = API.getUndoStack().length;
      const countBefore = h.elements.filter((el) => !el.isDeleted).length;

      // 1a. getFrameToUnwrap rejects unlocked frame with locked child (whether frame or all children selected)
      expect(getFrameToUnwrap([liveFrame], elementsMap)).toBeNull();
      expect(
        getFrameToUnwrap(
          [
            h.scene.getNonDeletedElement(unlockedChild.id)!,
            h.scene.getNonDeletedElement(lockedChild.id)!,
          ],
          elementsMap,
        ),
      ).toBeNull();

      // actionWrapSelectionInFrame label does NOT claim removeFrame, predicate is false, perform is no-op
      API.setSelectedElements([liveFrame]);
      const labelForFrame =
        typeof actionWrapSelectionInFrame.label === "function"
          ? actionWrapSelectionInFrame.label(h.elements, h.state, h.app)
          : actionWrapSelectionInFrame.label;
      expect(labelForFrame).not.toBe("labels.removeFrame");
      expect(
        h.app.actionManager.isActionEnabled(actionWrapSelectionInFrame),
      ).toBe(false);
      act(() => {
        h.app.actionManager.executeAction(actionWrapSelectionInFrame, "api");
      });
      expect(h.scene.getNonDeletedElement(unlockedFrame.id)).not.toBeNull();
      expect(h.scene.getNonDeletedElement(lockedChild.id)!.frameId).toBe(
        unlockedFrame.id,
      );

      // Direct unwrapFrame call also rejects
      expect(unwrapFrame(h.elements, h.state, liveFrame, h.app)).toBe(false);
      expect(h.scene.getNonDeletedElement(unlockedFrame.id)).not.toBeNull();
      expect(h.scene.getNonDeletedElement(lockedChild.id)!.frameId).toBe(
        unlockedFrame.id,
      );

      // 2. Frame whose child has locked bound text is rejected by getFrameToUnwrap, unwrapFrame, and actionWrapSelectionInFrame
      expect(getFrameToUnwrap([liveFrameLbt], elementsMap)).toBeNull();
      expect(
        getFrameToUnwrap(
          [h.scene.getNonDeletedElement(framedContainer.id)!],
          elementsMap,
        ),
      ).toBeNull();
      expect(unwrapFrame(h.elements, h.state, liveFrameLbt, h.app)).toBe(false);
      API.setSelectedElements([
        h.scene.getNonDeletedElement(framedContainer.id)!,
      ]);
      expect(
        h.app.actionManager.isActionEnabled(actionWrapSelectionInFrame),
      ).toBe(false);
      act(() => {
        h.app.actionManager.executeAction(actionWrapSelectionInFrame, "api");
      });
      expect(
        h.scene.getNonDeletedElement(frameWithLockedBoundText.id),
      ).not.toBeNull();
      expect(h.scene.getNonDeletedElement(framedLockedText.id)!.frameId).toBe(
        frameWithLockedBoundText.id,
      );

      // 3. Free unlocked container / arrow with locked bound text cannot be wrapped into a frame
      const liveFreeContainer = h.scene.getNonDeletedElement(freeContainer.id)!;
      const liveFreeArrow = h.scene.getNonDeletedElement(freeArrow.id)!;
      expect(canWrapElementsInFrame([liveFreeContainer], elementsMap)).toBe(
        false,
      );
      expect(canWrapElementsInFrame([liveFreeArrow], elementsMap)).toBe(false);

      const freeContainerVerBefore = liveFreeContainer.version;
      const freeTextVerBefore = h.scene.getNonDeletedElement(
        freeLockedText.id,
      )!.version;
      API.setSelectedElements([liveFreeContainer]);
      expect(
        h.app.actionManager.isActionEnabled(actionWrapSelectionInFrame),
      ).toBe(false);
      act(() => {
        h.app.actionManager.executeAction(actionWrapSelectionInFrame, "api");
      });
      expect(
        h.scene.getNonDeletedElement(freeContainer.id)!.frameId,
      ).toBeNull();
      expect(h.scene.getNonDeletedElement(freeContainer.id)!.version).toBe(
        freeContainerVerBefore,
      );
      expect(
        h.scene.getNonDeletedElement(freeLockedText.id)!.frameId,
      ).toBeNull();
      expect(h.scene.getNonDeletedElement(freeLockedText.id)!.version).toBe(
        freeTextVerBefore,
      );

      const freeArrowVerBefore = liveFreeArrow.version;
      const freeArrowTextVerBefore = h.scene.getNonDeletedElement(
        freeArrowLockedText.id,
      )!.version;
      API.setSelectedElements([liveFreeArrow]);
      expect(
        h.app.actionManager.isActionEnabled(actionWrapSelectionInFrame),
      ).toBe(false);
      act(() => {
        h.app.actionManager.executeAction(actionWrapSelectionInFrame, "api");
      });
      expect(h.scene.getNonDeletedElement(freeArrow.id)!.frameId).toBeNull();
      expect(h.scene.getNonDeletedElement(freeArrow.id)!.version).toBe(
        freeArrowVerBefore,
      );
      expect(
        h.scene.getNonDeletedElement(freeArrowLockedText.id)!.frameId,
      ).toBeNull();
      expect(
        h.scene.getNonDeletedElement(freeArrowLockedText.id)!.version,
      ).toBe(freeArrowTextVerBefore);
      expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(
        countBefore,
      );
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // 4. Wrapping outerRect does NOT pull in deselected standalone unlocked container with locked bound text
      const innerContainerVerBefore = h.scene.getNonDeletedElement(
        innerStandaloneContainer.id,
      )!.version;
      const innerTextVerBefore = h.scene.getNonDeletedElement(
        innerLockedText.id,
      )!.version;
      API.setSelectedElements([h.scene.getNonDeletedElement(outerRect.id)!]);
      act(() => {
        h.app.actionManager.executeAction(actionWrapSelectionInFrame, "api");
      });
      const outerFrameId = h.scene.getNonDeletedElement(outerRect.id)!.frameId;
      expect(outerFrameId).toBeTruthy();
      expect(
        h.scene.getNonDeletedElement(innerStandaloneContainer.id)!.frameId,
      ).toBeNull();
      expect(
        h.scene.getNonDeletedElement(innerStandaloneContainer.id)!.version,
      ).toBe(innerContainerVerBefore);
      expect(
        h.scene.getNonDeletedElement(innerLockedText.id)!.frameId,
      ).toBeNull();
      expect(h.scene.getNonDeletedElement(innerLockedText.id)!.version).toBe(
        innerTextVerBefore,
      );
    });

    it("actionSelectAllElementsInFrame excludes locked children and rejects locked frames", () => {
      const unlockedFrame = API.createElement({
        type: "frame",
        id: "sel94-unlocked-frame",
        x: 0,
        y: 0,
        width: 260,
        height: 180,
        locked: false,
      });
      const unlockedRect = API.createElement({
        type: "rectangle",
        id: "sel94-unlocked-rect",
        x: 20,
        y: 20,
        width: 60,
        height: 40,
        frameId: unlockedFrame.id,
        locked: false,
      });
      const unlockedContainer = API.createElement({
        type: "rectangle",
        id: "sel94-unlocked-container",
        x: 20,
        y: 90,
        width: 80,
        height: 50,
        frameId: unlockedFrame.id,
        locked: false,
        boundElements: [{ id: "sel94-bound-text", type: "text" }],
      });
      const boundText = API.createElement({
        type: "text",
        id: "sel94-bound-text",
        x: 35,
        y: 105,
        text: "hi",
        containerId: unlockedContainer.id,
        frameId: unlockedFrame.id,
        locked: false,
      });
      const lockedChild = API.createElement({
        type: "rectangle",
        id: "sel94-locked-child",
        x: 150,
        y: 20,
        width: 60,
        height: 40,
        frameId: unlockedFrame.id,
        locked: true,
      });

      const lockedFrame = API.createElement({
        type: "frame",
        id: "sel94-locked-frame",
        x: 340,
        y: 0,
        width: 240,
        height: 180,
        locked: true,
      });
      const lockedFrameChild = API.createElement({
        type: "rectangle",
        id: "sel94-lf-locked-child",
        x: 360,
        y: 20,
        width: 60,
        height: 40,
        frameId: lockedFrame.id,
        locked: true,
      });
      const asymUnlockedChild = API.createElement({
        type: "rectangle",
        id: "sel94-lf-asym-child",
        x: 450,
        y: 20,
        width: 60,
        height: 40,
        frameId: lockedFrame.id,
        locked: false,
      });

      API.updateScene({
        elements: [
          unlockedRect,
          unlockedContainer,
          boundText,
          lockedChild,
          unlockedFrame,
          lockedFrameChild,
          asymUnlockedChild,
          lockedFrame,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      // 1. Unlocked frame selects only unlocked non-bound children
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedFrame.id)!,
      ]);
      expect(
        h.app.actionManager.isActionEnabled(actionSelectAllElementsInFrame),
      ).toBe(true);
      act(() => {
        h.app.actionManager.executeAction(
          actionSelectAllElementsInFrame,
          "api",
        );
      });
      expect(
        API.getSelectedElements()
          .map((el) => el.id)
          .sort(),
      ).toEqual([unlockedContainer.id, unlockedRect.id].sort());

      // 2. Locked frame rejects selectAllElementsInFrame in predicate and perform
      API.setSelectedElements([h.scene.getNonDeletedElement(lockedFrame.id)!]);
      const undoLenBefore = API.getUndoStack().length;
      expect(
        h.app.actionManager.isActionEnabled(actionSelectAllElementsInFrame),
      ).toBe(false);
      act(() => {
        h.app.actionManager.executeAction(
          actionSelectAllElementsInFrame,
          "api",
        );
      });
      expect(API.getSelectedElements().map((el) => el.id)).toEqual([
        lockedFrame.id,
      ]);
      expect(API.getUndoStack().length).toBe(undoLenBefore);
    });

    it("onMagicframeToolSelect blocks locked elements, locked bound text, and locked MagicFrames while syncing unlocked bound text", async () => {
      const generate = vi.fn().mockResolvedValue({ html: "<html></html>" });
      h.app.setPlugins({ diagramToCode: { generate } });

      const lockedRect = API.createElement({
        type: "rectangle",
        id: "mf94-locked-rect",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        locked: true,
      });
      const containerWithLockedText = API.createElement({
        type: "rectangle",
        id: "mf94-container-lbt",
        x: 160,
        y: 0,
        width: 120,
        height: 80,
        locked: false,
        boundElements: [{ id: "mf94-lbt", type: "text" }],
      });
      const lockedText = API.createElement({
        type: "text",
        id: "mf94-lbt",
        x: 180,
        y: 25,
        text: "locked",
        containerId: containerWithLockedText.id,
        locked: true,
      });
      const lockedMagicFrame = API.createElement({
        type: "magicframe",
        id: "mf94-locked-mf",
        x: 0,
        y: 160,
        width: 240,
        height: 160,
        locked: true,
      });
      const childInLockedMf = API.createElement({
        type: "rectangle",
        id: "mf94-locked-mf-child",
        x: 40,
        y: 200,
        width: 60,
        height: 40,
        frameId: lockedMagicFrame.id,
        locked: true,
      });
      const unlockedContainer = API.createElement({
        type: "rectangle",
        id: "mf94-unlocked-container",
        x: 340,
        y: 160,
        width: 120,
        height: 80,
        locked: false,
        boundElements: [{ id: "mf94-unlocked-text", type: "text" }],
      });
      const unlockedText = API.createElement({
        type: "text",
        id: "mf94-unlocked-text",
        x: 360,
        y: 185,
        text: "ok",
        containerId: unlockedContainer.id,
        locked: false,
      });

      API.updateScene({
        elements: [
          lockedRect,
          containerWithLockedText,
          lockedText,
          childInLockedMf,
          lockedMagicFrame,
          unlockedContainer,
          unlockedText,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const countBefore = h.elements.filter((el) => !el.isDeleted).length;

      // 1. Locked rectangle selected -> activates magicframe tool without creating frame or mutating lockedRect
      const lockedRectVerBefore = h.scene.getNonDeletedElement(
        lockedRect.id,
      )!.version;
      API.setSelectedElements([h.scene.getNonDeletedElement(lockedRect.id)!]);
      act(() => {
        h.app.onMagicframeToolSelect();
      });
      expect(h.state.activeTool.type).toBe("magicframe");
      expect(h.scene.getNonDeletedElement(lockedRect.id)!.frameId).toBeNull();
      expect(h.scene.getNonDeletedElement(lockedRect.id)!.version).toBe(
        lockedRectVerBefore,
      );
      expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(
        countBefore,
      );
      expect(generate).not.toHaveBeenCalled();

      // 2. Unlocked container with locked bound text -> activates magicframe tool without creating frame or mutating either element
      act(() => {
        h.app.setActiveTool({ type: "selection" });
      });
      const cVerBefore = h.scene.getNonDeletedElement(
        containerWithLockedText.id,
      )!.version;
      const tVerBefore = h.scene.getNonDeletedElement(lockedText.id)!.version;
      API.setSelectedElements([
        h.scene.getNonDeletedElement(containerWithLockedText.id)!,
      ]);
      act(() => {
        h.app.onMagicframeToolSelect();
      });
      expect(h.state.activeTool.type).toBe("magicframe");
      expect(
        h.scene.getNonDeletedElement(containerWithLockedText.id)!.frameId,
      ).toBeNull();
      expect(
        h.scene.getNonDeletedElement(containerWithLockedText.id)!.version,
      ).toBe(cVerBefore);
      expect(h.scene.getNonDeletedElement(lockedText.id)!.frameId).toBeNull();
      expect(h.scene.getNonDeletedElement(lockedText.id)!.version).toBe(
        tVerBefore,
      );
      expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(
        countBefore,
      );
      expect(generate).not.toHaveBeenCalled();

      // 3. Locked MagicFrame selected -> canvas button hidden & tool select does not generate or insert iframe
      act(() => {
        h.app.setActiveTool({ type: "selection" });
      });
      API.setSelectedElements([
        h.scene.getNonDeletedElement(lockedMagicFrame.id)!,
      ]);
      expect(
        h.app.ownerDocument.querySelector(
          `button[title="${t("labels.convertToCode")}"]`,
        ),
      ).toBeNull();
      act(() => {
        h.app.onMagicframeToolSelect();
      });
      expect(h.state.activeTool.type).toBe("magicframe");
      expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(
        countBefore,
      );
      expect(generate).not.toHaveBeenCalled();

      // 4. Positive control: unlocked container with unlocked bound text wraps both into MagicFrame and generates
      act(() => {
        h.app.setActiveTool({ type: "selection" });
      });
      API.setSelectedElements([
        h.scene.getNonDeletedElement(unlockedContainer.id)!,
      ]);
      await act(async () => {
        h.app.onMagicframeToolSelect();
        await Promise.resolve();
      });
      const newMfId = h.scene.getNonDeletedElement(
        unlockedContainer.id,
      )!.frameId;
      expect(newMfId).toBeTruthy();
      const createdMf = h.scene.getNonDeletedElement(newMfId!);
      expect(createdMf && isMagicFrameElement(createdMf)).toBe(true);
      expect(h.scene.getNonDeletedElement(unlockedText.id)!.frameId).toBe(
        newMfId,
      );
      expect(generate).toHaveBeenCalledTimes(1);
    });
  });

  describe("crop, linear editor, polygon & link locking (#95a)", () => {
    it("actionToggleCropEditor blocks unlocked images inside locked frames while allowing free unlocked images", () => {
      const lockedFrame = API.createElement({
        type: "frame",
        id: "crop95-locked-frame",
        x: 0,
        y: 0,
        width: 240,
        height: 180,
        locked: true,
      });
      const imageInLockedFrame = API.createElement({
        type: "image",
        id: "crop95-img-in-lf",
        x: 20,
        y: 20,
        width: 100,
        height: 80,
        frameId: lockedFrame.id,
        locked: false,
      });
      const freeImage = API.createElement({
        type: "image",
        id: "crop95-free-img",
        x: 300,
        y: 20,
        width: 100,
        height: 80,
        locked: false,
      });

      API.updateScene({
        elements: [imageInLockedFrame, lockedFrame, freeImage],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const undoLenBefore = API.getUndoStack().length;
      API.setSelectedElements([
        h.scene.getNonDeletedElement(imageInLockedFrame.id)!,
      ]);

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
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // Positive control: free unlocked image enters crop editor cleanly
      API.setSelectedElements([h.scene.getNonDeletedElement(freeImage.id)!]);
      expect(h.app.actionManager.isActionEnabled(actionToggleCropEditor)).toBe(
        true,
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
      ).not.toBeNull();
      act(() => {
        h.app.actionManager.executeAction(actionToggleCropEditor, "api");
      });
      expect(h.state.croppingElementId).toBe(freeImage.id);
    });

    it("actionToggleLinearEditor and actionTogglePolygon block locked-frame children and arrows with locked bound text while allowing edit exit", () => {
      const lockedFrame = API.createElement({
        type: "frame",
        id: "lin95-locked-frame",
        x: 0,
        y: 0,
        width: 260,
        height: 200,
        locked: true,
      });
      const polygonInLockedFrame = API.createElement({
        type: "line",
        id: "lin95-poly-in-lf",
        x: 20,
        y: 20,
        width: 100,
        height: 100,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 0),
          pointFrom<LocalPoint>(100, 100),
          pointFrom<LocalPoint>(0, 0),
        ],
        polygon: true,
        frameId: lockedFrame.id,
        locked: false,
      });
      const arrowWithLockedLabel = API.createElement({
        type: "arrow",
        id: "lin95-arrow-lbt",
        x: 320,
        y: 40,
        width: 140,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(140, 0)],
        locked: false,
        boundElements: [{ id: "lin95-arrow-lbt-txt", type: "text" }],
      });
      const lockedArrowLabel = API.createElement({
        type: "text",
        id: "lin95-arrow-lbt-txt",
        x: 370,
        y: 30,
        text: "locked",
        containerId: arrowWithLockedLabel.id,
        locked: true,
      });
      const freeLine = API.createElement({
        type: "line",
        id: "lin95-free-line",
        x: 320,
        y: 120,
        width: 100,
        height: 100,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 0),
          pointFrom<LocalPoint>(100, 100),
          pointFrom<LocalPoint>(0, 0),
        ],
        polygon: false,
        locked: false,
      });
      const freeArrow = API.createElement({
        type: "arrow",
        id: "lin95-free-arrow",
        x: 500,
        y: 40,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        locked: false,
      });

      API.updateScene({
        elements: [
          polygonInLockedFrame,
          lockedFrame,
          arrowWithLockedLabel,
          lockedArrowLabel,
          freeLine,
          freeArrow,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const undoLenBefore = API.getUndoStack().length;

      // 1. Unlocked polygon line inside locked frame: both toggleLinearEditor and togglePolygon blocked
      const livePoly = h.scene.getNonDeletedElement(polygonInLockedFrame.id)!;
      const polyVerBefore = livePoly.version;
      API.setSelectedElements([livePoly]);
      expect(
        h.app.actionManager.isActionEnabled(actionToggleLinearEditor),
      ).toBe(false);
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
      const polyAfter = h.scene.getNonDeletedElement(polygonInLockedFrame.id);
      if (!polyAfter || !isLineElement(polyAfter)) {
        throw new Error("Expected line element");
      }
      expect(polyAfter.polygon).toBe(true);
      expect(polyAfter.version).toBe(polyVerBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // 2. Unlocked arrow with locked bound text: cannot enter linear editor
      const liveArrowLbt = h.scene.getNonDeletedElement(
        arrowWithLockedLabel.id,
      );
      if (!liveArrowLbt || !isArrowElement(liveArrowLbt)) {
        throw new Error("Expected arrow element");
      }
      API.setSelectedElements([liveArrowLbt]);
      expect(
        h.app.actionManager.isActionEnabled(actionToggleLinearEditor),
      ).toBe(false);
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
      act(() => {
        h.app.actionManager.executeAction(actionToggleLinearEditor, "api");
      });
      expect(h.state.selectedLinearElement?.isEditing ?? false).toBe(false);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // 2b. If already editing when locked, actionToggleLinearEditor still cleanly exits edit mode
      API.setAppState({
        selectedElementIds: { [liveArrowLbt.id]: true },
        selectedLinearElement: {
          ...new LinearElementEditor(
            liveArrowLbt,
            h.scene.getNonDeletedElementsMap(),
          ),
          isEditing: true,
        },
      });
      act(() => {
        h.app.actionManager.executeAction(actionToggleLinearEditor, "api");
      });
      expect(h.state.selectedLinearElement?.isEditing ?? false).toBe(false);

      // 3. Positive controls: free unlocked line & arrow still work
      API.setSelectedElements([h.scene.getNonDeletedElement(freeLine.id)!]);
      expect(h.app.actionManager.isActionEnabled(actionTogglePolygon)).toBe(
        true,
      );
      act(() => {
        h.app.actionManager.executeAction(actionTogglePolygon, "api");
      });
      const freeLineAfter = h.scene.getNonDeletedElement(freeLine.id);
      if (!freeLineAfter || !isLineElement(freeLineAfter)) {
        throw new Error("Expected free line element");
      }
      expect(freeLineAfter.polygon).toBe(true);

      API.setSelectedElements([h.scene.getNonDeletedElement(freeArrow.id)!]);
      expect(
        h.app.actionManager.isActionEnabled(actionToggleLinearEditor),
      ).toBe(true);
      act(() => {
        h.app.actionManager.executeAction(actionToggleLinearEditor, "api");
      });
      expect(h.state.selectedLinearElement?.isEditing).toBe(true);
    });

    it("actionLink blocks unlocked elements inside locked frames while allowing free unlocked elements", () => {
      const lockedFrame = API.createElement({
        type: "frame",
        id: "lnk95-locked-frame",
        x: 0,
        y: 0,
        width: 240,
        height: 160,
        locked: true,
      });
      const rectInLockedFrame = API.createElement({
        type: "rectangle",
        id: "lnk95-rect-in-lf",
        x: 20,
        y: 20,
        width: 80,
        height: 60,
        frameId: lockedFrame.id,
        locked: false,
      });
      const freeRect = API.createElement({
        type: "rectangle",
        id: "lnk95-free-rect",
        x: 300,
        y: 20,
        width: 80,
        height: 60,
        locked: false,
      });

      API.updateScene({
        elements: [rectInLockedFrame, lockedFrame, freeRect],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      API.setSelectedElements([
        h.scene.getNonDeletedElement(rectInLockedFrame.id)!,
      ]);
      expect(h.app.actionManager.isActionEnabled(actionLink)).toBe(false);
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
      act(() => {
        h.app.actionManager.executeAction(actionLink, "api");
      });
      expect(h.state.showHyperlinkPopup).not.toBe("editor");

      // Positive control: free unlocked rectangle opens hyperlink editor
      API.setSelectedElements([h.scene.getNonDeletedElement(freeRect.id)!]);
      expect(h.app.actionManager.isActionEnabled(actionLink)).toBe(true);
      expect(
        actionLink.PanelComponent!({
          elements: h.elements,
          appState: h.state,
          updateData: vi.fn(),
          appProps: h.app.props,
          app: h.app,
          renderAction: h.app.actionManager.renderAction,
        }),
      ).not.toBeNull();
      act(() => {
        h.app.actionManager.executeAction(actionLink, "api");
      });
      expect(h.state.showHyperlinkPopup).toBe("editor");
    });
  });

  describe("clipboard paste-split & replace-lines locking (#95b)", () => {
    it("App.clipboard splitTextIntoLines and replaceTextLines refuse to mutate locked or locked-frame texts", async () => {
      const origElementFromPoint = h.app.ownerDocument.elementFromPoint;
      Object.assign(h.app.ownerDocument, {
        elementFromPoint: () => GlobalTestState.canvas,
      });

      try {
        h.app.focusContainer();
        API.setAppState({ splitOnPaste: false });

        // Part A: paste multiline text -> lock it -> click split toast button -> must NOT split
        await act(async () => {
          await h.app.clipboard.pasteFromClipboard(
            createPasteEvent({ types: { "text/plain": "line one\nline two" } }),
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
        const pastedSingle = API.getSelectedElement();
        expect(pastedSingle.type).toBe("text");

        API.updateElement(pastedSingle, { locked: true });
        const pastedVerBefore = h.scene.getNonDeletedElement(
          pastedSingle.id,
        )!.version;
        const countBeforeSplit = h.elements.filter(
          (el) => !el.isDeleted,
        ).length;
        const undoBeforeSplit = API.getUndoStack().length;

        fireEvent.click(splitButton);

        const afterSingle = h.scene.getNonDeletedElement(pastedSingle.id);
        expect(afterSingle).not.toBeNull();
        expect(afterSingle!.isDeleted).toBe(false);
        expect(afterSingle!.version).toBe(pastedVerBefore);
        expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(
          countBeforeSplit,
        );
        expect(API.getUndoStack().length).toBe(undoBeforeSplit);
        expect(h.state.splitOnPaste).toBe(false);

        // Part B: paste split lines -> lock one line -> click join toast button -> must NOT replace
        API.setAppState({ splitOnPaste: true });
        h.app.focusContainer();
        await act(async () => {
          await h.app.clipboard.pasteFromClipboard(
            createPasteEvent({ types: { "text/plain": "alpha\nbeta" } }),
          );
        });
        const joinButton = await waitFor(() => {
          const btn =
            h.app.ownerDocument.querySelector<HTMLButtonElement>(
              ".Toast__action",
            );
          expect(btn).not.toBeNull();
          return btn!;
        });
        const pastedLines = API.getSelectedElements();
        expect(pastedLines).toHaveLength(2);

        // Lock the second line via a locked frame (tests effective locking too)
        const lockedFrame = API.createElement({
          type: "frame",
          id: "clip95-locked-frame",
          x: pastedLines[1].x - 10,
          y: pastedLines[1].y - 10,
          width: 200,
          height: 100,
          locked: true,
        });
        API.setElements([...h.elements, lockedFrame]);
        API.updateElement(pastedLines[1], { frameId: lockedFrame.id });

        const line0VerBefore = h.scene.getNonDeletedElement(
          pastedLines[0].id,
        )!.version;
        const line1VerBefore = h.scene.getNonDeletedElement(
          pastedLines[1].id,
        )!.version;
        const countBeforeJoin = h.elements.filter((el) => !el.isDeleted).length;
        const undoBeforeJoin = API.getUndoStack().length;

        fireEvent.click(joinButton);

        expect(h.scene.getNonDeletedElement(pastedLines[0].id)?.version).toBe(
          line0VerBefore,
        );
        expect(h.scene.getNonDeletedElement(pastedLines[1].id)?.version).toBe(
          line1VerBefore,
        );
        expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(
          countBeforeJoin,
        );
        expect(API.getUndoStack().length).toBe(undoBeforeJoin);
        expect(h.state.splitOnPaste).toBe(true);
      } finally {
        Object.assign(h.app.ownerDocument, {
          elementFromPoint: origElementFromPoint,
        });
      }
    });
  });

  describe("hyperlink & ElementLinkDialog effective-lock hardening (#98a)", () => {
    it("Hyperlink popup, ElementLinkDialog, and actionLinkToElement block unlocked elements inside locked frames while keeping clickable links and free elements working", async () => {
      const lockedFrame = API.createElement({
        type: "frame",
        id: "hl98-locked-frame",
        x: 0,
        y: 0,
        width: 240,
        height: 160,
        locked: true,
      });
      const rectInLockedFrame = {
        ...API.createElement({
          type: "rectangle",
          id: "hl98-rect-in-lf",
          x: 20,
          y: 20,
          width: 100,
          height: 60,
          frameId: lockedFrame.id,
          locked: false,
        }),
        link: "https://locked-frame.example",
      };
      const freeRect = {
        ...API.createElement({
          type: "rectangle",
          id: "hl98-free-rect",
          x: 320,
          y: 20,
          width: 100,
          height: 60,
          locked: false,
        }),
        link: "https://free.example",
      };

      API.updateScene({
        elements: [rectInLockedFrame, lockedFrame, freeRect],
        appState: { width: 1000, height: 800 },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const undoLenBefore = API.getUndoStack().length;
      const liveRectInLf = h.scene.getNonDeletedElement(rectInLockedFrame.id)!;
      const verBefore = liveRectInLf.version;

      // 1. actionLinkToElement predicate & perform reject unlocked element inside locked frame
      API.setSelectedElements([liveRectInLf]);
      expect(
        actionLinkToElement.predicate!(h.elements, h.state, h.app.props, h.app),
      ).toBe(false);
      act(() => {
        h.app.actionManager.executeAction(actionLinkToElement, "api");
      });
      expect(h.state.openDialog).toBeNull();

      // 2. Forcing Hyperlink popup open on rectInLockedFrame hides editor input & mutation buttons,
      //    while keeping the read-only <a href> link clickable!
      API.setAppState({ showHyperlinkPopup: "editor" });
      await waitFor(() => {
        expect(
          h.app.ownerDocument.querySelector(".excalidraw-hyperlinkContainer"),
        ).not.toBeNull();
      });
      expect(
        h.app.ownerDocument.querySelector(
          ".excalidraw-hyperlinkContainer-input",
        ),
      ).toBeNull();
      expect(
        h.app.ownerDocument.querySelector(
          ".excalidraw-hyperlinkContainer--edit",
        ),
      ).toBeNull();
      expect(
        h.app.ownerDocument.querySelector(
          ".excalidraw-hyperlinkContainer--remove",
        ),
      ).toBeNull();
      expect(
        h.app.ownerDocument.querySelector(
          `.excalidraw-hyperlinkContainer__buttons button[aria-label="${t(
            "labels.linkToElement",
          )}"]`,
        ),
      ).toBeNull();
      const linkAnchor = h.app.ownerDocument.querySelector<HTMLAnchorElement>(
        "a.excalidraw-hyperlinkContainer-link",
      );
      expect(linkAnchor).not.toBeNull();
      expect(linkAnchor!.getAttribute("href")).toBe(
        "https://locked-frame.example",
      );

      // 3. Even if ElementLinkDialog is forced open targeting rectInLockedFrame, confirm refuses to mutate
      API.setAppState({
        showHyperlinkPopup: false,
        openDialog: {
          name: "elementLinkSelector",
          sourceElementId: rectInLockedFrame.id,
        },
      });
      const dialogInput = await waitFor(() => {
        const el = h.app.ownerDocument.querySelector<HTMLInputElement>(
          ".ElementLinkDialog__input-field input",
        );
        expect(el).not.toBeNull();
        return el!;
      });
      fireEvent.change(dialogInput, {
        target: { value: "https://hijacked-frame.example" },
      });
      fireEvent.keyDown(dialogInput, { key: KEYS.ENTER });
      expect(h.state.openDialog).toBeNull();
      expect(h.scene.getNonDeletedElement(rectInLockedFrame.id)!.link).toBe(
        "https://locked-frame.example",
      );
      expect(h.scene.getNonDeletedElement(rectInLockedFrame.id)!.version).toBe(
        verBefore,
      );
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // 4. Positive control: free unlocked rectangle still exposes actionLinkToElement & Hyperlink buttons
      const liveFreeRect = h.scene.getNonDeletedElement(freeRect.id)!;
      API.setSelectedElements([liveFreeRect]);
      expect(
        actionLinkToElement.predicate!(h.elements, h.state, h.app.props, h.app),
      ).toBe(true);
      API.setAppState({ showHyperlinkPopup: "info" });
      await waitFor(() => {
        expect(
          h.app.ownerDocument.querySelector(
            ".excalidraw-hyperlinkContainer--edit",
          ),
        ).not.toBeNull();
      });
      expect(
        h.app.ownerDocument.querySelector(
          ".excalidraw-hyperlinkContainer--remove",
        ),
      ).not.toBeNull();
      act(() => {
        h.app.actionManager.executeAction(actionLinkToElement, "api");
      });
      expect(h.state.openDialog).toEqual({
        name: "elementLinkSelector",
        sourceElementId: freeRect.id,
      });
    });
  });

  describe("direct canvas entry-point effective-lock hardening (#98b)", () => {
    it("direct Enter, double-click, and text-tool paths block effectively locked images, lines, elbow fixedSegments, containers, and texts without leaking Undo entries", async () => {
      const lockedFrame = API.createElement({
        type: "frame",
        id: "dir98-locked-frame",
        x: 0,
        y: 0,
        width: 480,
        height: 420,
        locked: true,
      });
      const imgInLockedFrame: ExcalidrawImageElement = {
        ...API.createElement({
          type: "image",
          id: "dir98-img-in-lf",
          x: 20,
          y: 20,
          width: 100,
          height: 80,
          fileId: "dir98-img-file" as FileId,
          status: "saved",
          frameId: lockedFrame.id,
          locked: false,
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
      const lineInLockedFrame = API.createElement({
        type: "line",
        id: "dir98-line-in-lf",
        x: 160,
        y: 30,
        width: 100,
        height: 40,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(50, 40),
          pointFrom<LocalPoint>(100, 0),
        ],
        frameId: lockedFrame.id,
        locked: false,
      });
      const elbowInLockedFrame: ExcalidrawElbowArrowElement = {
        ...(API.createElement({
          type: "arrow",
          id: "dir98-elbow-in-lf",
          x: 20,
          y: 160,
          width: 120,
          height: 80,
          elbowed: true,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(60, 0),
            pointFrom<LocalPoint>(60, 80),
            pointFrom<LocalPoint>(120, 80),
          ],
          frameId: lockedFrame.id,
          locked: false,
        }) as ExcalidrawElbowArrowElement),
        fixedSegments: [
          {
            index: 2,
            start: pointFrom<LocalPoint>(60, 0),
            end: pointFrom<LocalPoint>(60, 80),
          },
        ],
      };
      const rectInLockedFrame = API.createElement({
        type: "rectangle",
        id: "dir98-rect-in-lf",
        x: 200,
        y: 160,
        width: 120,
        height: 80,
        frameId: lockedFrame.id,
        locked: false,
      });
      const textInLockedFrame = API.createElement({
        type: "text",
        id: "dir98-text-in-lf",
        x: 20,
        y: 300,
        width: 120,
        height: 30,
        text: "Locked Frame Text",
        frameId: lockedFrame.id,
        locked: false,
      });
      const arrowWithLockedLabel = API.createElement({
        type: "arrow",
        id: "dir98-arrow-lbt",
        x: 520,
        y: 40,
        width: 140,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(140, 0)],
        locked: false,
        boundElements: [{ id: "dir98-arrow-lbt-txt", type: "text" }],
      });
      const lockedArrowLabel = API.createElement({
        type: "text",
        id: "dir98-arrow-lbt-txt",
        x: 570,
        y: 30,
        text: "Locked Arrow Label",
        containerId: arrowWithLockedLabel.id,
        locked: true,
      });
      const freeImg = API.createElement({
        type: "image",
        id: "dir98-free-img",
        x: 520,
        y: 120,
        width: 100,
        height: 80,
        fileId: "dir98-free-file" as FileId,
        status: "saved",
        locked: false,
      });
      const freeLine = API.createElement({
        type: "line",
        id: "dir98-free-line",
        x: 520,
        y: 240,
        width: 100,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
        locked: false,
      });
      const freeText = API.createElement({
        type: "text",
        id: "dir98-free-text",
        x: 520,
        y: 300,
        width: 100,
        height: 25,
        text: "Free Text",
        locked: false,
      });

      API.updateScene({
        elements: [
          imgInLockedFrame,
          lineInLockedFrame,
          elbowInLockedFrame,
          rectInLockedFrame,
          textInLockedFrame,
          lockedFrame,
          arrowWithLockedLabel,
          lockedArrowLabel,
          freeImg,
          freeLine,
          freeText,
        ],
        appState: { width: 1000, height: 800 },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const undoLenBefore = API.getUndoStack().length;

      // 1. Unlocked image inside locked frame: Enter, dblclick, failsafe, and maybeUncropSides all blocked
      const liveImgInLf = h.scene.getNonDeletedElement(imgInLockedFrame.id);
      if (!liveImgInLf || !isImageElement(liveImgInLf)) {
        throw new Error("Expected image element");
      }
      const imgVerBefore = liveImgInLf.version;
      API.setSelectedElements([liveImgInLf]);
      Keyboard.keyPress(KEYS.ENTER);
      expect(h.state.croppingElementId).toBeNull();
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      mouse.doubleClickOn(liveImgInLf);
      expect(h.state.croppingElementId).toBeNull();
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      API.setAppState({ croppingElementId: liveImgInLf.id });
      expect(h.state.croppingElementId).toBeNull();
      expect(
        h.app.selectionTool.maybeUncropSides(
          liveImgInLf,
          liveImgInLf.x + liveImgInLf.width,
          liveImgInLf.y + liveImgInLf.height,
          false,
        ),
      ).toBe(false);
      expect(h.scene.getNonDeletedElement(imgInLockedFrame.id)!.version).toBe(
        imgVerBefore,
      );

      // 2. Unlocked line inside locked frame: Enter & dblclick blocked with zero Undo leak
      const liveLineInLf = h.scene.getNonDeletedElement(lineInLockedFrame.id)!;
      API.setSelectedElements([liveLineInLf]);
      Keyboard.keyPress(KEYS.ENTER);
      expect(h.state.selectedLinearElement?.isEditing ?? false).toBe(false);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      mouse.doubleClickOn(liveLineInLf);
      expect(h.state.selectedLinearElement?.isEditing ?? false).toBe(false);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // 3. Unlocked arrow with locked bound text: Ctrl+Enter & Enter blocked with zero scheduleCapture() leak
      const liveArrowLbt = h.scene.getNonDeletedElement(
        arrowWithLockedLabel.id,
      )!;
      API.setSelectedElements([liveArrowLbt]);
      Keyboard.withModifierKeys({ ctrl: true }, () => {
        Keyboard.keyPress(KEYS.ENTER);
      });
      expect(h.state.selectedLinearElement?.isEditing ?? false).toBe(false);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      Keyboard.keyPress(KEYS.ENTER);
      expect(h.state.editingTextElement).toBeNull();
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // 4. Unlocked elbow arrow inside locked frame: dblclick on fixedSegment midpoint does NOT deleteFixedSegment
      const liveElbow = h.scene.getNonDeletedElement(elbowInLockedFrame.id);
      if (!liveElbow || !isElbowArrow(liveElbow)) {
        throw new Error("Expected elbow arrow element");
      }
      const elbowVerBefore = liveElbow.version;
      const elbowMap = h.scene.getNonDeletedElementsMap();
      const midPoints = LinearElementEditor.getEditorMidPoints(
        liveElbow,
        elbowMap,
        h.state,
      );
      const fixedMidpoint = midPoints.find((pt) => pt !== null);
      expect(fixedMidpoint).toBeDefined();
      API.setAppState({
        selectedElementIds: { [liveElbow.id]: true },
        selectedLinearElement: new LinearElementEditor(liveElbow, elbowMap),
      });
      mouse.doubleClickAt(fixedMidpoint![0], fixedMidpoint![1]);
      const elbowAfter = h.scene.getNonDeletedElement(elbowInLockedFrame.id);
      if (!elbowAfter || !isElbowArrow(elbowAfter)) {
        throw new Error("Expected elbow arrow");
      }
      expect(elbowAfter.fixedSegments).toHaveLength(1);
      expect(elbowAfter.version).toBe(elbowVerBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // 5. Unlocked rectangle & text inside locked frame: Enter & dblclick when selected blocked
      const liveRectInLf = h.scene.getNonDeletedElement(rectInLockedFrame.id)!;
      const rectVerBefore = liveRectInLf.version;
      API.setAppState({
        selectedElementIds: { [liveRectInLf.id]: true },
        selectedLinearElement: null,
      });
      Keyboard.keyPress(KEYS.ENTER);
      expect(h.state.editingTextElement).toBeNull();
      mouse.doubleClickOn(liveRectInLf);
      expect(h.state.editingTextElement).toBeNull();
      expect(
        h.scene.getNonDeletedElement(rectInLockedFrame.id)!.boundElements,
      ).toBeNull();
      expect(h.scene.getNonDeletedElement(rectInLockedFrame.id)!.version).toBe(
        rectVerBefore,
      );

      const liveTextInLf = h.scene.getNonDeletedElement(textInLockedFrame.id)!;
      API.setSelectedElements([liveTextInLf]);
      Keyboard.keyPress(KEYS.ENTER);
      expect(h.state.editingTextElement).toBeNull();
      mouse.doubleClickOn(liveTextInLf);
      expect(h.state.editingTextElement).toBeNull();

      // 5a. Single-clicking an already-selected unlocked text inside a locked frame must NOT create a phantom text element
      const countBeforeTextClick = h.elements.filter(
        (el) => !el.isDeleted,
      ).length;
      API.setSelectedElements([liveTextInLf]);
      mouse.clickOn(liveTextInLf);
      expect(h.state.editingTextElement).toBeNull();
      expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(
        countBeforeTextClick,
      );

      // 5a-2. Dragging a selected unlocked cropped image inside a locked frame (and mid-drag crop-region pan when frame locks) must NOT mutate x/y or crop
      const fakeImgEl = new Image();
      Object.defineProperty(fakeImgEl, "naturalWidth", { value: 200 });
      Object.defineProperty(fakeImgEl, "naturalHeight", { value: 160 });
      h.app.imageCache.set(liveImgInLf.fileId!, {
        image: fakeImgEl,
        mimeType: "image/png",
      });
      const imgXBeforeDrag = liveImgInLf.x;
      const imgYBeforeDrag = liveImgInLf.y;
      const imgCropBeforeDrag = { ...liveImgInLf.crop! };
      API.setSelectedElements([liveImgInLf]);
      mouse.downAt(liveImgInLf.x + 30, liveImgInLf.y + 30);
      mouse.moveTo(liveImgInLf.x + 70, liveImgInLf.y + 60);
      mouse.up();
      const imgAfterDrag = h.scene.getNonDeletedElement(imgInLockedFrame.id);
      if (!imgAfterDrag || !isImageElement(imgAfterDrag)) {
        throw new Error("Expected image element");
      }
      expect(imgAfterDrag.x).toBe(imgXBeforeDrag);
      expect(imgAfterDrag.y).toBe(imgYBeforeDrag);
      expect(imgAfterDrag.crop).toEqual(imgCropBeforeDrag);

      // Mid-drag crop-region pan: start cropping an unlocked image inside an unlocked frame, lock the frame mid-drag, then move pointer
      const tempFrame = API.createElement({
        type: "frame",
        id: "dir98-temp-frame",
        x: 680,
        y: 20,
        width: 220,
        height: 180,
        locked: false,
      });
      const croppedInTempFrame: ExcalidrawImageElement = {
        ...API.createElement({
          type: "image",
          id: "dir98-crop-pan-img",
          x: 700,
          y: 40,
          width: 100,
          height: 80,
          fileId: liveImgInLf.fileId!,
          status: "saved",
          frameId: tempFrame.id,
          locked: false,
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
      API.setElements([...h.elements, croppedInTempFrame, tempFrame]);
      const liveTempImg = h.scene.getNonDeletedElement(croppedInTempFrame.id);
      if (!liveTempImg || !isImageElement(liveTempImg)) {
        throw new Error("Expected temp cropped image");
      }
      API.setSelectedElements([liveTempImg]);
      Keyboard.keyPress(KEYS.ENTER);
      expect(h.state.croppingElementId).toBe(liveTempImg.id);

      const panXBefore = liveTempImg.x;
      const panYBefore = liveTempImg.y;
      const panCropBefore = { ...liveTempImg.crop! };
      act(() => {
        mouse.downAt(liveTempImg.x + 40, liveTempImg.y + 40);
        // Lock the parent frame mid-drag while croppingElementId is still active
        const liveTempFrame = h.scene.getNonDeletedElement(tempFrame.id)!;
        h.scene.mutateElement(liveTempFrame, { locked: true });
        expect(h.state.croppingElementId).toBe(liveTempImg.id);
        mouse.moveTo(liveTempImg.x + 80, liveTempImg.y + 70);
        mouse.up();
      });
      const tempImgAfterPan = h.scene.getNonDeletedElement(
        croppedInTempFrame.id,
      );
      if (!tempImgAfterPan || !isImageElement(tempImgAfterPan)) {
        throw new Error("Expected temp cropped image");
      }
      expect(tempImgAfterPan.x).toBe(panXBefore);
      expect(tempImgAfterPan.y).toBe(panYBefore);
      expect(tempImgAfterPan.crop).toEqual(panCropBefore);
      API.setAppState({ croppingElementId: null, isCropping: false });

      // 5b. Text tool click over unselected rect/text inside locked frame does NOT bind/edit them
      //     (creates freestanding text outside the locked frame instead)
      API.setSelectedElements([]);
      UI.clickTool("text");
      mouse.clickAt(
        liveRectInLf.x + liveRectInLf.width / 2,
        liveRectInLf.y + liveRectInLf.height / 2,
      );
      const createdOverRect = h.state.editingTextElement;
      expect(createdOverRect).not.toBeNull();
      expect(createdOverRect!.containerId).toBeNull();
      expect(createdOverRect!.frameId).toBeNull();
      expect(
        h.scene.getNonDeletedElement(rectInLockedFrame.id)!.boundElements,
      ).toBeNull();
      const editorOverRect = await getTextEditor();
      expect(editorOverRect).not.toBeNull();
      fireEvent.keyDown(editorOverRect!, { key: KEYS.ESCAPE });
      expect(h.state.editingTextElement).toBeNull();

      UI.clickTool("text");
      mouse.clickAt(
        liveTextInLf.x + liveTextInLf.width / 2,
        liveTextInLf.y + liveTextInLf.height / 2,
      );
      const createdOverText = h.state.editingTextElement;
      expect(createdOverText).not.toBeNull();
      expect(createdOverText!.id).not.toBe(liveTextInLf.id);
      expect(createdOverText!.frameId).toBeNull();
      const editorOverText = await getTextEditor();
      expect(editorOverText).not.toBeNull();
      fireEvent.keyDown(editorOverText!, { key: KEYS.ESCAPE });
      expect(h.state.editingTextElement).toBeNull();

      // 6. Positive controls: free unlocked image, line, and text still enter editors via Enter
      UI.clickTool("selection");
      API.setSelectedElements([h.scene.getNonDeletedElement(freeImg.id)!]);
      Keyboard.keyPress(KEYS.ENTER);
      expect(h.state.croppingElementId).toBe(freeImg.id);
      Keyboard.keyPress(KEYS.ESCAPE);
      expect(h.state.croppingElementId).toBeNull();

      API.setSelectedElements([h.scene.getNonDeletedElement(freeLine.id)!]);
      Keyboard.keyPress(KEYS.ENTER);
      expect(h.state.selectedLinearElement?.isEditing).toBe(true);
      Keyboard.keyPress(KEYS.ESCAPE);

      API.setSelectedElements([h.scene.getNonDeletedElement(freeText.id)!]);
      Keyboard.keyPress(KEYS.ENTER);
      expect(h.state.editingTextElement?.id).toBe(freeText.id);
    });
  });

  describe("Wave 10 #102: direct canvas resize/rotate handles, mixed-selection drag, linear editor pointers, and locked arrow-label drag", () => {
    it("blocks dragging a locked bound text label on an unlocked arrow and any label on an arrow inside a locked frame, while keeping unlocked arrow labels draggable", () => {
      const unlockedArrow = API.createElement({
        type: "arrow",
        id: "lbl102-unlocked-arrow",
        x: 60,
        y: 120,
        width: 240,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(240, 0)],
        boundElements: [{ id: "lbl102-locked-text", type: "text" }],
        locked: false,
      });
      const lockedLabel = {
        ...API.createElement({
          type: "text",
          id: "lbl102-locked-text",
          x: 102,
          y: 105,
          width: 60,
          height: 30,
          text: "locked",
          containerId: unlockedArrow.id,
          locked: true,
        }),
        labelPosition: 0.3,
      };

      const lockedFrame = API.createElement({
        type: "frame",
        id: "lbl102-locked-frame",
        x: 40,
        y: 220,
        width: 300,
        height: 120,
        locked: true,
      });
      const arrowInLockedFrame = API.createElement({
        type: "arrow",
        id: "lbl102-lf-arrow",
        x: 60,
        y: 280,
        width: 240,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(240, 0)],
        frameId: lockedFrame.id,
        boundElements: [{ id: "lbl102-lf-text", type: "text" }],
        locked: false,
      });
      const unlockedLabelInLf = {
        ...API.createElement({
          type: "text",
          id: "lbl102-lf-text",
          x: 102,
          y: 265,
          width: 60,
          height: 30,
          text: "framed",
          containerId: arrowInLockedFrame.id,
          frameId: null,
          locked: false,
        }),
        labelPosition: 0.3,
      };

      const freeArrow = API.createElement({
        type: "arrow",
        id: "lbl102-free-arrow",
        x: 60,
        y: 420,
        width: 240,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(240, 0)],
        boundElements: [{ id: "lbl102-free-text", type: "text" }],
        locked: false,
      });
      const freeLabel = {
        ...API.createElement({
          type: "text",
          id: "lbl102-free-text",
          x: 102,
          y: 405,
          width: 60,
          height: 30,
          text: "free",
          containerId: freeArrow.id,
          locked: false,
        }),
        labelPosition: 0.3,
      };

      API.updateScene({
        elements: [
          unlockedArrow,
          lockedLabel,
          arrowInLockedFrame,
          lockedFrame,
          unlockedLabelInLf,
          freeArrow,
          freeLabel,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const hasElementHistorySince = (startLen: number) =>
        API.getUndoStack()
          .slice(startLen)
          .some((delta) => !delta.elements.isEmpty());

      const undoLenBefore = API.getUndoStack().length;
      const elementsMap = h.scene.getNonDeletedElementsMap();

      // 1. Unlocked arrow with locked bound text: pre-populate selectedLinearElement and drag across label
      const liveUnlockedArrow = h.scene.getNonDeletedElement(unlockedArrow.id);
      if (!liveUnlockedArrow || !isArrowElement(liveUnlockedArrow)) {
        throw new Error("Expected unlocked arrow element");
      }
      const liveLockedLabel = h.scene.getNonDeletedElement(lockedLabel.id)!;
      const lockedLabelXBefore = liveLockedLabel.x;
      const lockedLabelYBefore = liveLockedLabel.y;
      const lockedLabelVerBefore = liveLockedLabel.version;

      expect(
        h.app.arrowText.isBoundTextGrabbable(liveUnlockedArrow, 132, 120),
      ).toBe(false);

      API.setAppState({
        selectedElementIds: { [liveUnlockedArrow.id]: true },
        selectedLinearElement: new LinearElementEditor(
          liveUnlockedArrow,
          elementsMap,
        ),
      });

      mouse.downAt(132, 120);
      mouse.moveTo(260, 120);
      mouse.upAt(260, 120);

      const lockedLabelAfter = h.scene.getNonDeletedElement(lockedLabel.id);
      if (!lockedLabelAfter || !isTextElement(lockedLabelAfter)) {
        throw new Error("Expected locked label text element");
      }
      expect(lockedLabelAfter.labelPosition).toBe(0.3);
      expect(lockedLabelAfter.x).toBe(lockedLabelXBefore);
      expect(lockedLabelAfter.y).toBe(lockedLabelYBefore);
      expect(lockedLabelAfter.version).toBe(lockedLabelVerBefore);
      expect(hasElementHistorySince(undoLenBefore)).toBe(false);

      // 2. Unlocked arrow inside locked frame: drag across its label must not mutate
      const liveLfArrow = h.scene.getNonDeletedElement(arrowInLockedFrame.id);
      if (!liveLfArrow || !isArrowElement(liveLfArrow)) {
        throw new Error("Expected locked-frame arrow element");
      }
      const liveLfLabel = h.scene.getNonDeletedElement(unlockedLabelInLf.id)!;
      const lfLabelVerBefore = liveLfLabel.version;

      expect(h.app.arrowText.isBoundTextGrabbable(liveLfArrow, 132, 280)).toBe(
        false,
      );

      API.setAppState({
        selectedElementIds: { [liveLfArrow.id]: true },
        selectedLinearElement: new LinearElementEditor(
          liveLfArrow,
          h.scene.getNonDeletedElementsMap(),
        ),
      });

      mouse.downAt(132, 280);
      mouse.moveTo(260, 280);
      mouse.upAt(260, 280);

      const lfLabelAfter = h.scene.getNonDeletedElement(unlockedLabelInLf.id);
      if (!lfLabelAfter || !isTextElement(lfLabelAfter)) {
        throw new Error("Expected framed arrow label");
      }
      expect(lfLabelAfter.labelPosition).toBe(0.3);
      expect(lfLabelAfter.version).toBe(lfLabelVerBefore);
      expect(hasElementHistorySince(undoLenBefore)).toBe(false);

      // 3. Positive control: dragging unlocked label along free unlocked arrow succeeds
      const liveFreeArrow = h.scene.getNonDeletedElement(freeArrow.id);
      if (!liveFreeArrow || !isArrowElement(liveFreeArrow)) {
        throw new Error("Expected free arrow element");
      }
      expect(
        h.app.arrowText.isBoundTextGrabbable(liveFreeArrow, 132, 420),
      ).toBe(true);

      API.setAppState({
        selectedElementIds: { [liveFreeArrow.id]: true },
        selectedLinearElement: new LinearElementEditor(
          liveFreeArrow,
          h.scene.getNonDeletedElementsMap(),
        ),
      });

      mouse.downAt(132, 420);
      mouse.moveTo(260, 420);
      mouse.upAt(260, 420);

      const freeLabelAfter = h.scene.getNonDeletedElement(freeLabel.id);
      if (!freeLabelAfter || !isTextElement(freeLabelAfter)) {
        throw new Error("Expected free arrow label");
      }
      expect(freeLabelAfter.labelPosition).toBeGreaterThan(0.6);
    });

    it("blocks resize/rotate transform handles and mixed-selection drag for locked-frame children, containers with locked bound text, and unlocked frames with locked children", () => {
      const lockedFrame = API.createElement({
        type: "frame",
        id: "tr102-locked-frame",
        x: 20,
        y: 20,
        width: 240,
        height: 200,
        locked: true,
      });
      const rectInLockedFrame = API.createElement({
        type: "rectangle",
        id: "tr102-lf-rect",
        x: 60,
        y: 60,
        width: 100,
        height: 80,
        backgroundColor: "blue",
        fillStyle: "solid",
        frameId: lockedFrame.id,
        locked: false,
      });

      const ctrWithLockedText = API.createElement({
        type: "rectangle",
        id: "tr102-ctr-lbt",
        x: 340,
        y: 60,
        width: 120,
        height: 80,
        backgroundColor: "green",
        fillStyle: "solid",
        boundElements: [{ id: "tr102-lbt", type: "text" }],
        locked: false,
      });
      const lockedBoundText = API.createElement({
        type: "text",
        id: "tr102-lbt",
        x: 370,
        y: 85,
        width: 60,
        height: 30,
        text: "stay",
        containerId: ctrWithLockedText.id,
        locked: true,
      });

      const freeRect = API.createElement({
        type: "rectangle",
        id: "tr102-free-rect",
        x: 340,
        y: 240,
        width: 100,
        height: 80,
        backgroundColor: "red",
        fillStyle: "solid",
        locked: false,
      });

      const unlockedFrameWithLockedChild = API.createElement({
        type: "frame",
        id: "tr102-uf",
        x: 20,
        y: 280,
        width: 220,
        height: 160,
        locked: false,
      });
      const lockedChildInUf = API.createElement({
        type: "rectangle",
        id: "tr102-uf-locked-child",
        x: 60,
        y: 320,
        width: 80,
        height: 60,
        frameId: unlockedFrameWithLockedChild.id,
        locked: true,
      });

      API.updateScene({
        elements: [
          rectInLockedFrame,
          lockedFrame,
          ctrWithLockedText,
          lockedBoundText,
          freeRect,
          lockedChildInUf,
          unlockedFrameWithLockedChild,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const hasElementHistorySince = (startLen: number) =>
        API.getUndoStack()
          .slice(startLen)
          .some((delta) => !delta.elements.isEmpty());

      const undoLenBefore = API.getUndoStack().length;

      // 1. Resize & rotate handles on unlocked rect inside locked frame are blocked
      const liveLfRect = h.scene.getNonDeletedElement(rectInLockedFrame.id)!;
      const lfVerBefore = liveLfRect.version;
      expect(
        h.app.selectionTool.getTransformHandleAt(
          [liveLfRect],
          liveLfRect.x + liveLfRect.width + 6,
          liveLfRect.y + liveLfRect.height + 6,
          "mouse",
        ),
      ).toBeNull();
      UI.resize(liveLfRect, "se", [60, 40]);
      UI.rotate(liveLfRect, [50, 30]);

      const lfAfterHandle = h.scene.getNonDeletedElement(rectInLockedFrame.id)!;
      expect(lfAfterHandle.x).toBe(60);
      expect(lfAfterHandle.y).toBe(60);
      expect(lfAfterHandle.width).toBe(100);
      expect(lfAfterHandle.height).toBe(80);
      expect(lfAfterHandle.angle).toBe(0);
      expect(lfAfterHandle.version).toBe(lfVerBefore);
      expect(hasElementHistorySince(undoLenBefore)).toBe(false);

      // 2. Resize & rotate handles on unlocked container with locked bound text are blocked
      const liveCtr = h.scene.getNonDeletedElement(ctrWithLockedText.id)!;
      const liveLbt = h.scene.getNonDeletedElement(lockedBoundText.id)!;
      const ctrVerBefore = liveCtr.version;
      const lbtVerBefore = liveLbt.version;

      expect(
        h.app.selectionTool.getTransformHandleAt(
          [liveCtr],
          liveCtr.x + liveCtr.width + 6,
          liveCtr.y + liveCtr.height + 6,
          "mouse",
        ),
      ).toBeNull();
      UI.resize(liveCtr, "se", [60, 40]);
      UI.rotate(liveCtr, [50, 30]);

      const ctrAfter = h.scene.getNonDeletedElement(ctrWithLockedText.id)!;
      const lbtAfter = h.scene.getNonDeletedElement(lockedBoundText.id)!;
      expect(ctrAfter.width).toBe(120);
      expect(ctrAfter.height).toBe(80);
      expect(ctrAfter.angle).toBe(0);
      expect(ctrAfter.version).toBe(ctrVerBefore);
      expect(lbtAfter.version).toBe(lbtVerBefore);
      expect(hasElementHistorySince(undoLenBefore)).toBe(false);

      // 3. Mixed-selection drag & resize [rectInLockedFrame, freeRect] are blocked
      const liveFree = h.scene.getNonDeletedElement(freeRect.id)!;
      const freeVerBefore = liveFree.version;

      API.setSelectedElements([liveLfRect, liveFree]);
      mouse.downAt(390, 280);
      mouse.moveTo(450, 330);
      mouse.upAt(450, 330);

      UI.resize([liveLfRect, liveFree], "se", [50, 40]);

      const lfAfterMixed = h.scene.getNonDeletedElement(rectInLockedFrame.id)!;
      const freeAfterMixed = h.scene.getNonDeletedElement(freeRect.id)!;
      expect(lfAfterMixed.x).toBe(60);
      expect(lfAfterMixed.y).toBe(60);
      expect(lfAfterMixed.width).toBe(100);
      expect(lfAfterMixed.frameId).toBe(lockedFrame.id);
      expect(lfAfterMixed.version).toBe(lfVerBefore);
      expect(freeAfterMixed.x).toBe(340);
      expect(freeAfterMixed.y).toBe(240);
      expect(freeAfterMixed.width).toBe(100);
      expect(freeAfterMixed.version).toBe(freeVerBefore);
      expect(hasElementHistorySince(undoLenBefore)).toBe(false);

      // 4. Dragging unlocked frame containing locked child is blocked
      const liveUf = h.scene.getNonDeletedElement(
        unlockedFrameWithLockedChild.id,
      )!;
      const liveUfChild = h.scene.getNonDeletedElement(lockedChildInUf.id)!;
      const ufVerBefore = liveUf.version;
      const ufChildVerBefore = liveUfChild.version;

      API.setSelectedElements([liveUf]);
      mouse.downAt(120, 280);
      mouse.moveTo(180, 330);
      mouse.upAt(180, 330);

      expect(
        h.scene.getNonDeletedElement(unlockedFrameWithLockedChild.id)!.x,
      ).toBe(20);
      expect(
        h.scene.getNonDeletedElement(unlockedFrameWithLockedChild.id)!.version,
      ).toBe(ufVerBefore);
      expect(h.scene.getNonDeletedElement(lockedChildInUf.id)!.x).toBe(60);
      expect(h.scene.getNonDeletedElement(lockedChildInUf.id)!.version).toBe(
        ufChildVerBefore,
      );
      expect(hasElementHistorySince(undoLenBefore)).toBe(false);

      // 4b. Resizing unlockedFrameWithLockedChild (alone and mixed with freeRect) is blocked
      //     and never mutates lockedChildInUf.frameId or version
      expect(
        h.app.selectionTool.getTransformHandleAt(
          [liveUf],
          liveUf.x + liveUf.width + 6,
          liveUf.y + liveUf.height + 6,
          "mouse",
        ),
      ).toBeNull();
      UI.resize(liveUf, "se", [-120, -100]);

      const ufAfterResize = h.scene.getNonDeletedElement(
        unlockedFrameWithLockedChild.id,
      )!;
      const ufChildAfterResize = h.scene.getNonDeletedElement(
        lockedChildInUf.id,
      )!;
      expect(ufAfterResize.width).toBe(220);
      expect(ufAfterResize.height).toBe(160);
      expect(ufAfterResize.version).toBe(ufVerBefore);
      expect(ufChildAfterResize.frameId).toBe(unlockedFrameWithLockedChild.id);
      expect(ufChildAfterResize.version).toBe(ufChildVerBefore);

      // Mixed [unlockedFrameWithLockedChild, freeRect] resize is also blocked
      expect(
        h.app.selectionTool.getTransformHandleAt(
          [liveUf, liveFree],
          liveFree.x + liveFree.width + 6,
          liveUf.y + liveUf.height + 6,
          "mouse",
        ),
      ).toBeNull();
      UI.resize([liveUf, liveFree], "se", [60, 40]);

      expect(
        h.scene.getNonDeletedElement(unlockedFrameWithLockedChild.id)!.version,
      ).toBe(ufVerBefore);
      expect(h.scene.getNonDeletedElement(lockedChildInUf.id)!.frameId).toBe(
        unlockedFrameWithLockedChild.id,
      );
      expect(h.scene.getNonDeletedElement(lockedChildInUf.id)!.version).toBe(
        ufChildVerBefore,
      );
      expect(h.scene.getNonDeletedElement(freeRect.id)!.width).toBe(100);
      expect(h.scene.getNonDeletedElement(freeRect.id)!.version).toBe(
        freeVerBefore,
      );
      expect(hasElementHistorySince(undoLenBefore)).toBe(false);

      // 5. Positive controls: dragging, resizing, and rotating freeRect alone all work
      API.setSelectedElements([h.scene.getNonDeletedElement(freeRect.id)!]);
      mouse.downAt(390, 280);
      mouse.moveTo(430, 300);
      mouse.upAt(430, 300);
      expect(h.scene.getNonDeletedElement(freeRect.id)!.x).toBe(380);
      expect(h.scene.getNonDeletedElement(freeRect.id)!.y).toBe(260);

      UI.resize(h.scene.getNonDeletedElement(freeRect.id)!, "se", [40, 20]);
      expect(h.scene.getNonDeletedElement(freeRect.id)!.width).toBeGreaterThan(
        100,
      );

      UI.rotate(h.scene.getNonDeletedElement(freeRect.id)!, [50, 30]);
      expect(h.scene.getNonDeletedElement(freeRect.id)!.angle).not.toBe(0);
    });

    it("blocks linear editor pointer entry points, point/midpoint/elbow/focus-point drags, and elbow normalization on locked-frame arrows and arrows with locked bound text", async () => {
      const lockedFrame = API.createElement({
        type: "frame",
        id: "lin102-lf",
        x: 20,
        y: 20,
        width: 460,
        height: 360,
        locked: true,
      });
      const arrowInLf = API.createElement({
        type: "arrow",
        id: "lin102-lf-arrow",
        x: 60,
        y: 80,
        width: 200,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
        frameId: lockedFrame.id,
        locked: false,
      });
      const elbowInLf = API.createElement({
        type: "arrow",
        id: "lin102-lf-elbow",
        x: 60,
        y: 200,
        width: 200,
        height: 100,
        elbowed: true,
        roundness: null,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(100, 0),
          pointFrom<LocalPoint>(100, 100),
          pointFrom<LocalPoint>(200, 100),
        ],
        fixedSegments: [
          {
            index: 2,
            start: pointFrom<LocalPoint>(100, 0),
            end: pointFrom<LocalPoint>(100, 100),
          },
        ],
        frameId: lockedFrame.id,
        locked: false,
      }) as ExcalidrawElbowArrowElement;

      const arrowWithLockedLabel = API.createElement({
        type: "arrow",
        id: "lin102-lbt-arrow",
        x: 60,
        y: 440,
        width: 240,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(240, 0)],
        boundElements: [{ id: "lin102-lbt-text", type: "text" }],
        locked: false,
      });
      const lockedLabel = API.createElement({
        type: "text",
        id: "lin102-lbt-text",
        x: 150,
        y: 425,
        width: 60,
        height: 30,
        text: "pin",
        containerId: arrowWithLockedLabel.id,
        locked: true,
      });

      const boundTargetInLf = API.createElement({
        type: "rectangle",
        id: "lin102-lf-target",
        x: 340,
        y: 60,
        width: 100,
        height: 80,
        frameId: lockedFrame.id,
        boundElements: [{ id: "lin102-lf-bound-arrow", type: "arrow" }],
        locked: false,
      });
      const boundArrowInLf = API.createElement({
        type: "arrow",
        id: "lin102-lf-bound-arrow",
        x: 280,
        y: 100,
        width: 60,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(60, 0)],
        endBinding: {
          elementId: boundTargetInLf.id,
          mode: "inside",
          fixedPoint: [0.5, 0.5],
        },
        frameId: lockedFrame.id,
        locked: false,
      });

      const freeArrow = API.createElement({
        type: "arrow",
        id: "lin102-free-arrow",
        x: 60,
        y: 540,
        width: 200,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
        locked: false,
      });

      API.updateScene({
        elements: [
          arrowInLf,
          elbowInLf,
          boundTargetInLf,
          boundArrowInLf,
          lockedFrame,
          arrowWithLockedLabel,
          lockedLabel,
          freeArrow,
        ],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const hasElementHistorySince = (startLen: number) =>
        API.getUndoStack()
          .slice(startLen)
          .some((delta) => !delta.elements.isEmpty());

      const undoLenBefore = API.getUndoStack().length;

      // 1. Clicking & hovering arrowInLf must not enter edit mode or highlight handles/midpoints
      mouse.clickAt(160, 80);
      mouse.moveTo(160, 80);
      mouse.moveTo(260, 80);
      expect(h.state.selectedLinearElement?.isEditing ?? false).toBe(false);
      expect(h.state.selectedLinearElement?.hoverPointIndex ?? -1).toBe(-1);
      expect(
        h.state.selectedLinearElement?.segmentMidPointHoveredCoords ?? null,
      ).toBeNull();

      // 2. Pre-populated selectedLinearElement on arrowInLf: dragging endpoint & midpoint is blocked
      const liveLfArrow = h.scene.getNonDeletedElement(arrowInLf.id);
      if (!liveLfArrow || !isArrowElement(liveLfArrow)) {
        throw new Error("Expected locked-frame arrow element");
      }
      const lfArrowVerBefore = liveLfArrow.version;
      const lfPointsBefore = liveLfArrow.points.map((p) => [...p]);

      API.setAppState({
        selectedElementIds: { [liveLfArrow.id]: true },
        selectedLinearElement: new LinearElementEditor(
          liveLfArrow,
          h.scene.getNonDeletedElementsMap(),
        ),
      });

      // Drag end point (260, 80) -> (320, 120)
      mouse.downAt(260, 80);
      mouse.moveTo(320, 120);
      mouse.upAt(320, 120);

      // Drag midpoint (160, 80) -> (160, 130)
      mouse.downAt(160, 80);
      mouse.moveTo(160, 130);
      mouse.upAt(160, 130);

      const lfArrowAfter = h.scene.getNonDeletedElement(arrowInLf.id);
      if (!lfArrowAfter || !isLinearElement(lfArrowAfter)) {
        throw new Error("Expected locked-frame arrow");
      }
      expect(lfArrowAfter.points).toEqual(lfPointsBefore);
      expect(lfArrowAfter.version).toBe(lfArrowVerBefore);
      expect(hasElementHistorySince(undoLenBefore)).toBe(false);

      // 3. Pre-populated selectedLinearElement on elbowInLf: dragging fixed segment & pointerup must not mutate or bump version
      const liveLfElbow = h.scene.getNonDeletedElement(elbowInLf.id);
      if (!liveLfElbow || !isElbowArrow(liveLfElbow)) {
        throw new Error("Expected locked-frame elbow arrow element");
      }
      const lfElbowVerBefore = liveLfElbow.version;
      const lfElbowPointsBefore = liveLfElbow.points.map((p) => [...p]);

      const elbowEditor = new LinearElementEditor(
        liveLfElbow,
        h.scene.getNonDeletedElementsMap(),
      );
      API.setAppState({
        selectedElementIds: { [liveLfElbow.id]: true },
        selectedLinearElement: {
          ...elbowEditor,
          initialState: {
            ...elbowEditor.initialState,
            segmentMidpoint: {
              value: pointFrom<GlobalPoint>(160, 250),
              index: 2,
              added: false,
            },
          },
        },
      });

      mouse.downAt(160, 250);
      mouse.moveTo(210, 250);
      mouse.upAt(210, 250);

      const lfElbowAfter = h.scene.getNonDeletedElement(elbowInLf.id);
      if (!lfElbowAfter || !isElbowArrow(lfElbowAfter)) {
        throw new Error("Expected locked-frame elbow arrow");
      }
      expect(lfElbowAfter.points).toEqual(lfElbowPointsBefore);
      expect(lfElbowAfter.version).toBe(lfElbowVerBefore);
      expect(hasElementHistorySince(undoLenBefore)).toBe(false);

      // 4. Arrow with locked bound text: clicking/hovering does not expose point handles,
      //    and dragging endpoint with pre-populated editor does not mutate arrow or locked label
      API.setAppState({ selectedElementIds: {}, selectedLinearElement: null });
      mouse.clickAt(80, 440);
      mouse.moveTo(300, 440);
      expect(h.state.selectedLinearElement?.isEditing ?? false).toBe(false);
      expect(h.state.selectedLinearElement?.hoverPointIndex ?? -1).toBe(-1);

      const liveLbtArrow = h.scene.getNonDeletedElement(
        arrowWithLockedLabel.id,
      );
      if (!liveLbtArrow || !isArrowElement(liveLbtArrow)) {
        throw new Error("Expected arrow with locked label element");
      }
      const lbtArrowVerBefore = liveLbtArrow.version;
      const lbtTextVerBefore = h.scene.getNonDeletedElement(
        lockedLabel.id,
      )!.version;

      API.setAppState({
        selectedElementIds: { [liveLbtArrow.id]: true },
        selectedLinearElement: new LinearElementEditor(
          liveLbtArrow,
          h.scene.getNonDeletedElementsMap(),
        ),
      });

      mouse.downAt(300, 440);
      mouse.moveTo(380, 490);
      mouse.upAt(380, 490);

      const lbtArrowAfter = h.scene.getNonDeletedElement(
        arrowWithLockedLabel.id,
      );
      if (!lbtArrowAfter || !isArrowElement(lbtArrowAfter)) {
        throw new Error("Expected arrow with locked label");
      }
      expect(lbtArrowAfter.version).toBe(lbtArrowVerBefore);
      expect(h.scene.getNonDeletedElement(lockedLabel.id)!.version).toBe(
        lbtTextVerBefore,
      );
      expect(hasElementHistorySince(undoLenBefore)).toBe(false);

      // 4b. Pre-populated focus-point drag on boundArrowInLf does not mutate endBinding or version
      const liveBoundArrowInLf = h.scene.getNonDeletedElement(
        boundArrowInLf.id,
      );
      if (!liveBoundArrowInLf || !isArrowElement(liveBoundArrowInLf)) {
        throw new Error("Expected bound arrow inside locked frame");
      }
      const boundArrowVerBefore = liveBoundArrowInLf.version;
      const boundArrowEditor = new LinearElementEditor(
        liveBoundArrowInLf,
        h.scene.getNonDeletedElementsMap(),
      );
      API.setAppState({
        selectedElementIds: { [liveBoundArrowInLf.id]: true },
        selectedLinearElement: {
          ...boundArrowEditor,
          hoveredFocusPointBinding: "end",
          draggedFocusPointBinding: "end",
        },
      });
      mouse.downAt(390, 100);
      mouse.moveTo(420, 120);
      mouse.upAt(420, 120);

      const boundArrowAfter = h.scene.getNonDeletedElement(boundArrowInLf.id);
      if (!boundArrowAfter || !isArrowElement(boundArrowAfter)) {
        throw new Error("Expected bound arrow inside locked frame");
      }
      expect(boundArrowAfter.endBinding?.fixedPoint).toEqual([0.5, 0.5]);
      expect(boundArrowAfter.version).toBe(boundArrowVerBefore);
      expect(hasElementHistorySince(undoLenBefore)).toBe(false);

      // 4c. Mid-drag lock and viewModeEnabled toggle clear all transient selectedLinearElement
      //     fields & suggestedBinding on pointerUp (both edit mode and non-edit mode)
      const liveFreeArrowBeforeMidDrag = h.scene.getNonDeletedElement(
        freeArrow.id,
      );
      if (
        !liveFreeArrowBeforeMidDrag ||
        !isArrowElement(liveFreeArrowBeforeMidDrag)
      ) {
        throw new Error("Expected free arrow element");
      }
      const midDragEditorBase = new LinearElementEditor(
        liveFreeArrowBeforeMidDrag,
        h.scene.getNonDeletedElementsMap(),
      );
      const suggestedTarget = h.scene.getNonDeletedElement(boundTargetInLf.id);
      if (!suggestedTarget || suggestedTarget.type !== "rectangle") {
        throw new Error("Expected suggested target rectangle");
      }

      // (i) Edit mode locked mid-drag: pointerUp resets transient editor state & suggestedBinding
      API.setAppState({
        selectedElementIds: { [liveFreeArrowBeforeMidDrag.id]: true },
        selectedLinearElement: {
          ...midDragEditorBase,
          isEditing: true,
        },
      });
      mouse.downAt(260, 540);
      mouse.moveTo(275, 540);
      await act(async () => {
        await new Promise((resolve) =>
          h.app.ownerWindow.requestAnimationFrame(resolve),
        );
      });
      // Simulate mid-drag transient state right before the arrow is locked remotely
      API.setAppState({
        suggestedBinding: { element: suggestedTarget },
        selectedLinearElement: {
          ...h.state.selectedLinearElement!,
          isEditing: true,
          isDragging: true,
          selectedPointsIndices: [1],
          hoverPointIndex: 1,
          segmentMidPointHoveredCoords: pointFrom<GlobalPoint>(160, 540),
          hoveredFocusPointBinding: "end",
          draggedFocusPointBinding: null,
          initialState: {
            ...h.state.selectedLinearElement!.initialState,
            lastClickedPoint: 1,
            segmentMidpoint: {
              value: pointFrom<GlobalPoint>(160, 540),
              index: 1,
              added: false,
            },
          },
        },
      });
      act(() => {
        h.scene.mutateElement(h.scene.getNonDeletedElement(freeArrow.id)!, {
          locked: true,
        });
      });
      mouse.upAt(275, 540);

      expect(h.state.suggestedBinding).toBeNull();
      expect(h.state.selectedLinearElement).not.toBeNull();
      expect(h.state.selectedLinearElement!.isDragging).toBe(false);
      expect(h.state.selectedLinearElement!.isEditing).toBe(false);
      expect(h.state.selectedLinearElement!.selectedPointsIndices).toBeNull();
      expect(h.state.selectedLinearElement!.initialState.lastClickedPoint).toBe(
        -1,
      );
      expect(
        h.state.selectedLinearElement!.initialState.segmentMidpoint.index,
      ).toBeNull();
      expect(
        h.state.selectedLinearElement!.hoveredFocusPointBinding,
      ).toBeNull();
      expect(h.state.selectedLinearElement!.hoverPointIndex).toBe(-1);
      expect(
        h.state.selectedLinearElement!.segmentMidPointHoveredCoords,
      ).toBeNull();

      // Unlock freeArrow for next check
      act(() => {
        h.scene.mutateElement(h.scene.getNonDeletedElement(freeArrow.id)!, {
          locked: false,
        });
      });

      // (ii) Non-edit mode locked mid-drag (even when isDragging is false):
      //      pointerUp still clears suggestedBinding and all transient editor fields
      const liveFreeArrowForNonEdit = h.scene.getNonDeletedElement(
        freeArrow.id,
      );
      if (
        !liveFreeArrowForNonEdit ||
        !isArrowElement(liveFreeArrowForNonEdit)
      ) {
        throw new Error("Expected free arrow element");
      }
      const nonEditEditorBase = new LinearElementEditor(
        liveFreeArrowForNonEdit,
        h.scene.getNonDeletedElementsMap(),
      );
      API.setAppState({
        selectedElementIds: { [liveFreeArrowForNonEdit.id]: true },
        selectedLinearElement: nonEditEditorBase,
      });
      const nonEditEndX =
        liveFreeArrowForNonEdit.x + liveFreeArrowForNonEdit.points[1][0];
      const nonEditEndY =
        liveFreeArrowForNonEdit.y + liveFreeArrowForNonEdit.points[1][1];
      mouse.downAt(nonEditEndX, nonEditEndY);
      mouse.moveTo(nonEditEndX + 15, nonEditEndY);
      await act(async () => {
        await new Promise((resolve) =>
          h.app.ownerWindow.requestAnimationFrame(resolve),
        );
      });
      expect(h.state.selectedLinearElement?.isDragging).toBe(true);
      API.setAppState({
        suggestedBinding: { element: suggestedTarget },
        selectedLinearElement: {
          ...h.state.selectedLinearElement!,
          isEditing: false,
          isDragging: false,
          hoverPointIndex: 1,
          segmentMidPointHoveredCoords: pointFrom<GlobalPoint>(160, 540),
          hoveredFocusPointBinding: "end",
          draggedFocusPointBinding: null,
          initialState: {
            ...h.state.selectedLinearElement!.initialState,
            lastClickedPoint: 1,
            segmentMidpoint: {
              value: pointFrom<GlobalPoint>(160, 540),
              index: 2,
              added: false,
            },
          },
        },
      });
      act(() => {
        h.scene.mutateElement(h.scene.getNonDeletedElement(freeArrow.id)!, {
          locked: true,
        });
      });
      mouse.upAt(nonEditEndX + 15, nonEditEndY);

      expect(h.state.suggestedBinding).toBeNull();
      expect(h.state.selectedLinearElement).not.toBeNull();
      expect(h.state.selectedLinearElement!.isDragging).toBe(false);
      expect(h.state.selectedLinearElement!.isEditing).toBe(false);
      expect(h.state.selectedLinearElement!.initialState.lastClickedPoint).toBe(
        -1,
      );
      expect(
        h.state.selectedLinearElement!.initialState.segmentMidpoint.index,
      ).toBeNull();
      expect(
        h.state.selectedLinearElement!.hoveredFocusPointBinding,
      ).toBeNull();
      expect(h.state.selectedLinearElement!.hoverPointIndex).toBe(-1);
      expect(
        h.state.selectedLinearElement!.segmentMidPointHoveredCoords,
      ).toBeNull();

      // (iii) Toggling viewModeEnabled mid-drag clears selectedLinearElement & suggestedBinding
      act(() => {
        h.scene.mutateElement(h.scene.getNonDeletedElement(freeArrow.id)!, {
          locked: false,
        });
      });
      const liveFreeArrowForVm = h.scene.getNonDeletedElement(freeArrow.id);
      if (!liveFreeArrowForVm || !isArrowElement(liveFreeArrowForVm)) {
        throw new Error("Expected free arrow element");
      }
      API.setAppState({
        selectedElementIds: { [liveFreeArrowForVm.id]: true },
        selectedLinearElement: new LinearElementEditor(
          liveFreeArrowForVm,
          h.scene.getNonDeletedElementsMap(),
        ),
      });
      const vmEndX = liveFreeArrowForVm.x + liveFreeArrowForVm.points[1][0];
      const vmEndY = liveFreeArrowForVm.y + liveFreeArrowForVm.points[1][1];
      mouse.downAt(vmEndX, vmEndY);
      mouse.moveTo(vmEndX + 15, vmEndY);
      await act(async () => {
        await new Promise((resolve) =>
          h.app.ownerWindow.requestAnimationFrame(resolve),
        );
      });
      API.setAppState({
        viewModeEnabled: true,
        suggestedBinding: { element: suggestedTarget },
      });
      mouse.upAt(vmEndX + 15, vmEndY);

      expect(h.state.suggestedBinding).toBeNull();
      expect(h.state.selectedLinearElement).toBeNull();

      API.setAppState({ viewModeEnabled: false });

      // 5. Positive control: dragging endpoint of free unlocked arrow updates points
      API.setAppState({ selectedElementIds: {}, selectedLinearElement: null });
      const liveFreeForPos = h.scene.getNonDeletedElement(freeArrow.id);
      if (!liveFreeForPos || !isArrowElement(liveFreeForPos)) {
        throw new Error("Expected free arrow");
      }
      const posEndX = liveFreeForPos.x + liveFreeForPos.points[1][0];
      const posEndY = liveFreeForPos.y + liveFreeForPos.points[1][1];
      const prevPointX = liveFreeForPos.points[1][0];
      mouse.clickAt(liveFreeForPos.x + 100, liveFreeForPos.y);
      expect(h.state.selectedLinearElement?.elementId).toBe(freeArrow.id);

      mouse.downAt(posEndX, posEndY);
      mouse.moveTo(posEndX + 60, posEndY + 50);
      mouse.upAt(posEndX + 60, posEndY + 50);

      const freeArrowAfter = h.scene.getNonDeletedElement(freeArrow.id);
      if (!freeArrowAfter || !isArrowElement(freeArrowAfter)) {
        throw new Error("Expected free arrow");
      }
      expect(freeArrowAfter.points[1][0]).toBeGreaterThan(prevPointX);
      expect(freeArrowAfter.points[1][1]).toBeGreaterThan(0);
    });
  });

  describe("Wave 13 #118: actionSelectAll lock & viewMode hardening", () => {
    it("excludes unlocked children (including arrows) inside a locked frame and does not attach LinearElementEditor", () => {
      const lockedFrame = API.createElement({
        type: "frame",
        id: "sa118-locked-frame",
        x: 0,
        y: 0,
        width: 260,
        height: 200,
        locked: true,
      });
      const unlockedChild = API.createElement({
        type: "rectangle",
        id: "sa118-locked-frame-child",
        x: 20,
        y: 20,
        width: 80,
        height: 60,
        frameId: lockedFrame.id,
        locked: false,
      });
      const unlockedChildArrow = API.createElement({
        type: "arrow",
        id: "sa118-locked-frame-arrow",
        x: 20,
        y: 120,
        width: 100,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
        frameId: lockedFrame.id,
        locked: false,
      });
      const externalRect = API.createElement({
        type: "rectangle",
        id: "sa118-external-rect",
        x: 340,
        y: 20,
        width: 80,
        height: 60,
        locked: false,
      });

      API.setElements([
        unlockedChild,
        unlockedChildArrow,
        lockedFrame,
        externalRect,
      ]);
      API.executeAction(actionSelectAll);

      expect(h.state.selectedElementIds).toEqual({
        [externalRect.id]: true,
      });
      expect(h.state.selectedLinearElement).toBeNull();

      // Scene containing only a locked frame and an unlocked child arrow selects nothing
      API.setElements([unlockedChildArrow, lockedFrame]);
      API.executeAction(actionSelectAll);

      expect(h.state.selectedElementIds).toEqual({});
      expect(h.state.selectedGroupIds).toEqual({});
      expect(h.state.selectedLinearElement).toBeNull();
    });

    it("never pulls locked elements or mixed-locked / nested-locked group siblings into selection", () => {
      const unlockedInMixed = API.createElement({
        type: "rectangle",
        id: "sa118-mixed-u",
        x: 0,
        y: 0,
        width: 60,
        height: 60,
        groupIds: ["sa118-g-mixed"],
        locked: false,
      });
      const lockedInMixed = API.createElement({
        type: "rectangle",
        id: "sa118-mixed-l",
        x: 80,
        y: 0,
        width: 60,
        height: 60,
        groupIds: ["sa118-g-mixed"],
        locked: true,
      });

      // Nested group where outer sibling is locked
      const unlockedNestedInner = API.createElement({
        type: "rectangle",
        id: "sa118-nested-inner-u",
        x: 0,
        y: 100,
        width: 60,
        height: 60,
        groupIds: ["sa118-g-inner1", "sa118-g-outer1"],
        locked: false,
      });
      const lockedNestedOuter = API.createElement({
        type: "rectangle",
        id: "sa118-nested-outer-l",
        x: 80,
        y: 100,
        width: 60,
        height: 60,
        groupIds: ["sa118-g-outer1"],
        locked: true,
      });

      // Nested group where inner member is locked
      const lockedNestedInner = API.createElement({
        type: "rectangle",
        id: "sa118-nested-inner-l",
        x: 0,
        y: 200,
        width: 60,
        height: 60,
        groupIds: ["sa118-g-inner2", "sa118-g-outer2"],
        locked: true,
      });
      const unlockedNestedOuter = API.createElement({
        type: "rectangle",
        id: "sa118-nested-outer-u",
        x: 80,
        y: 200,
        width: 60,
        height: 60,
        groupIds: ["sa118-g-outer2"],
        locked: false,
      });

      // Group containing an unlocked child of a locked frame
      const lockedFrame = API.createElement({
        type: "frame",
        id: "sa118-lf-grp",
        x: 200,
        y: 0,
        width: 140,
        height: 140,
        locked: true,
      });
      const childInLockedFrameGrouped = API.createElement({
        type: "rectangle",
        id: "sa118-lf-child-grp",
        x: 220,
        y: 20,
        width: 60,
        height: 60,
        frameId: lockedFrame.id,
        groupIds: ["sa118-g-lfchild"],
        locked: false,
      });
      const siblingOfLfChild = API.createElement({
        type: "rectangle",
        id: "sa118-lf-sibling",
        x: 380,
        y: 20,
        width: 60,
        height: 60,
        groupIds: ["sa118-g-lfchild"],
        locked: false,
      });

      // Group containing a locked frame + an unlocked external sibling
      const lockedFrameGrouped = API.createElement({
        type: "frame",
        id: "sa118-lf-grouped-frame",
        x: 200,
        y: 180,
        width: 140,
        height: 120,
        groupIds: ["sa118-g-lframe"],
        locked: true,
      });
      const siblingOfLockedFrame = API.createElement({
        type: "rectangle",
        id: "sa118-lf-grouped-sibling",
        x: 380,
        y: 180,
        width: 60,
        height: 60,
        groupIds: ["sa118-g-lframe"],
        locked: false,
      });

      // Clean unlocked group (with a deleted locked member that must NOT poison the group)
      const deletedLockedInClean = API.createElement({
        type: "rectangle",
        id: "sa118-clean-del-l",
        x: 460,
        y: 0,
        width: 40,
        height: 40,
        groupIds: ["sa118-g-clean"],
        locked: true,
        isDeleted: true,
      });
      const cleanG1 = API.createElement({
        type: "rectangle",
        id: "sa118-clean-1",
        x: 460,
        y: 100,
        width: 60,
        height: 60,
        groupIds: ["sa118-g-clean"],
        locked: false,
      });
      const cleanG2 = API.createElement({
        type: "rectangle",
        id: "sa118-clean-2",
        x: 540,
        y: 100,
        width: 60,
        height: 60,
        groupIds: ["sa118-g-clean"],
        locked: false,
      });

      API.setElements([
        unlockedInMixed,
        lockedInMixed,
        unlockedNestedInner,
        lockedNestedOuter,
        lockedNestedInner,
        unlockedNestedOuter,
        childInLockedFrameGrouped,
        lockedFrame,
        siblingOfLfChild,
        lockedFrameGrouped,
        siblingOfLockedFrame,
        deletedLockedInClean,
        cleanG1,
        cleanG2,
      ]);
      API.executeAction(actionSelectAll);

      expect(h.state.selectedElementIds).toEqual({
        [cleanG1.id]: true,
        [cleanG2.id]: true,
      });
      expect(h.state.selectedGroupIds).toEqual({
        "sa118-g-clean": true,
      });
    });

    it("excludes unlocked containers with locked bound text (standalone and grouped)", () => {
      const containerWithLockedText = API.createElement({
        type: "rectangle",
        id: "sa118-lbt-container",
        x: 0,
        y: 0,
        width: 100,
        height: 60,
        boundElements: [{ id: "sa118-lbt-text", type: "text" }],
        locked: false,
      });
      const lockedBoundText = API.createElement({
        type: "text",
        id: "sa118-lbt-text",
        x: 20,
        y: 20,
        text: "locked",
        containerId: containerWithLockedText.id,
        locked: true,
      });

      // Grouped container whose locked bound text lacks groupIds (asymmetric)
      const groupedContainer = API.createElement({
        type: "rectangle",
        id: "sa118-glbt-container",
        x: 160,
        y: 0,
        width: 100,
        height: 60,
        groupIds: ["sa118-g-lbt"],
        locked: false,
      });
      const groupedLockedText = API.createElement({
        type: "text",
        id: "sa118-glbt-text",
        x: 180,
        y: 20,
        text: "asym",
        containerId: groupedContainer.id,
        locked: true,
      });
      const groupedSibling = API.createElement({
        type: "rectangle",
        id: "sa118-glbt-sibling",
        x: 280,
        y: 0,
        width: 80,
        height: 60,
        groupIds: ["sa118-g-lbt"],
        locked: false,
      });

      const freeRect = API.createElement({
        type: "rectangle",
        id: "sa118-free-rect",
        x: 420,
        y: 0,
        width: 80,
        height: 60,
        locked: false,
      });

      API.setElements([
        containerWithLockedText,
        lockedBoundText,
        groupedContainer,
        groupedLockedText,
        groupedSibling,
        freeRect,
      ]);
      API.executeAction(actionSelectAll);

      expect(h.state.selectedElementIds).toEqual({
        [freeRect.id]: true,
      });
      expect(h.state.selectedGroupIds).toEqual({});
    });

    it("keeps unlocked frames with locked children selectable, clears selection on locked-only scenes, blocks viewModeEnabled, and supports direct perform()", () => {
      // 1. Unlocked frame containing a locked child remains selectable (frame wins over children; locked child never selected)
      const unlockedFrame = API.createElement({
        type: "frame",
        id: "sa118-uf",
        x: 0,
        y: 0,
        width: 240,
        height: 180,
        locked: false,
      });
      const lockedChild = API.createElement({
        type: "rectangle",
        id: "sa118-uf-locked-child",
        x: 20,
        y: 20,
        width: 60,
        height: 40,
        frameId: unlockedFrame.id,
        locked: true,
      });
      const unlockedChild = API.createElement({
        type: "rectangle",
        id: "sa118-uf-unlocked-child",
        x: 120,
        y: 20,
        width: 60,
        height: 40,
        frameId: unlockedFrame.id,
        locked: false,
      });

      API.setElements([lockedChild, unlockedChild, unlockedFrame]);
      API.executeAction(actionSelectAll);

      expect(h.state.selectedElementIds).toEqual({
        [unlockedFrame.id]: true,
      });

      // 2. Scene with only locked elements clears prior selection & editingGroupId cleanly
      const onlyLocked = API.createElement({
        type: "rectangle",
        id: "sa118-only-locked",
        x: 0,
        y: 0,
        width: 80,
        height: 60,
        locked: true,
      });
      API.setElements([onlyLocked]);
      API.setAppState({
        selectedElementIds: { [onlyLocked.id]: true },
        editingGroupId: "stale-group",
      });
      API.executeAction(actionSelectAll);

      expect(h.state.selectedElementIds).toEqual({});
      expect(h.state.selectedGroupIds).toEqual({});
      expect(h.state.editingGroupId).toBeNull();

      // 3. viewModeEnabled blocks direct API execution without changing selection or Undo stack
      const unlockedRect = API.createElement({
        type: "rectangle",
        id: "sa118-vm-rect",
        x: 0,
        y: 0,
        width: 80,
        height: 60,
        locked: false,
      });
      API.updateScene({
        elements: [unlockedRect],
        appState: { viewModeEnabled: true, selectedElementIds: {} },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      const undoLenBefore = API.getUndoStack().length;
      act(() => {
        h.app.actionManager.executeAction(actionSelectAll, "api");
      });
      expect(h.state.selectedElementIds).toEqual({});
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // 4. Direct perform(customElements, appState) falls back to arrayToMap when customElements !== scene elements
      const customLockedFrame = API.createElement({
        type: "frame",
        id: "sa118-direct-lf",
        x: 0,
        y: 0,
        width: 200,
        height: 150,
        locked: true,
      });
      const customChild = API.createElement({
        type: "rectangle",
        id: "sa118-direct-child",
        x: 20,
        y: 20,
        width: 60,
        height: 40,
        frameId: customLockedFrame.id,
        locked: false,
      });
      const customExternal = API.createElement({
        type: "rectangle",
        id: "sa118-direct-ext",
        x: 260,
        y: 20,
        width: 60,
        height: 40,
        locked: false,
      });
      const directResult = actionSelectAll.perform(
        syncInvalidIndices([customChild, customLockedFrame, customExternal]),
        { ...h.state, viewModeEnabled: false },
        null,
        h.app,
      );
      expect(directResult).not.toBe(false);
      if (directResult && !("then" in directResult)) {
        expect(directResult.appState?.selectedElementIds).toEqual({
          [customExternal.id]: true,
        });
      }
    });
  });
});
