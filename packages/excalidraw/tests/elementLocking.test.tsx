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
  isLinearElement,
  isTextElement,
  relayoutStickyNotes,
  showSelectedShapeActions,
  syncStickyNoteInk,
} from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";
import { vi } from "vitest";

import type { LocalPoint } from "@excalidraw/math";
import type { ExcalidrawArrowElement } from "@excalidraw/element/types";

import {
  actionBringForward,
  actionBringToFront,
  actionCopy,
  actionCopyStyles,
  actionCut,
  actionDeleteSelected,
  actionFlipHorizontal,
  actionFlipVertical,
  actionPasteStyles,
  actionSelectAll,
  actionSendBackward,
  actionSendToBack,
} from "../actions";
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
import { getShapeActionPredicates } from "../components/shapeActionPredicates";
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
});
