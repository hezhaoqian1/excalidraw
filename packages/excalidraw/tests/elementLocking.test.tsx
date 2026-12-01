import { CODES, KEYS, isDarwin } from "@excalidraw/common";
import {
  CaptureUpdateAction,
  LinearElementEditor,
  isLinearElement,
  isTextElement,
} from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";
import { vi } from "vitest";

import type { LocalPoint } from "@excalidraw/math";

import {
  actionBringForward,
  actionBringToFront,
  actionCopy,
  actionCut,
  actionDeleteSelected,
  actionFlipHorizontal,
  actionFlipVertical,
  actionSelectAll,
  actionSendBackward,
  actionSendToBack,
} from "../actions";
import { t } from "../i18n";
import { Excalidraw } from "../index";

import { API } from "../tests/helpers/api";
import { Keyboard, Pointer, UI } from "../tests/helpers/ui";
import { act, render, unmountComponent } from "../tests/test-utils";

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
});
