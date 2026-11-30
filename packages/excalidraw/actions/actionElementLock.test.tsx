import { queryByTestId, fireEvent } from "@testing-library/react";
import React from "react";

import { Excalidraw } from "../index";
import { API } from "../tests/helpers/api";
import { Pointer, UI } from "../tests/helpers/ui";
import { act, render, unmountComponent } from "../tests/test-utils";

import { actionToggleElementLock } from "./actionElementLock";

unmountComponent();

const { h } = window;
const mouse = new Pointer("mouse");

describe("element locking", () => {
  it("should not show unlockAllElements action in contextMenu if no elements locked", async () => {
    await render(<Excalidraw />);

    mouse.rightClickAt(0, 0);

    const item = queryByTestId(UI.queryContextMenu()!, "unlockAllElements");
    expect(item).toBe(null);
  });

  it("should unlock all elements and select them when using unlockAllElements action in contextMenu", async () => {
    await render(
      <Excalidraw
        initialData={{
          elements: [
            API.createElement({
              x: 100,
              y: 100,
              width: 100,
              height: 100,
              locked: true,
            }),
            API.createElement({
              x: 100,
              y: 100,
              width: 100,
              height: 100,
              locked: true,
            }),
            API.createElement({
              x: 100,
              y: 100,
              width: 100,
              height: 100,
              locked: false,
            }),
          ],
        }}
      />,
    );

    mouse.rightClickAt(0, 0);

    expect(Object.keys(h.state.selectedElementIds).length).toBe(0);
    expect(h.elements.map((el) => el.locked)).toEqual([true, true, false]);

    const item = queryByTestId(UI.queryContextMenu()!, "unlockAllElements");
    expect(item).not.toBe(null);

    fireEvent.click(item!.querySelector("button")!);

    expect(h.elements.map((el) => el.locked)).toEqual([false, false, false]);
    // should select the unlocked elements
    expect(h.state.selectedElementIds).toEqual({
      [h.elements[0].id]: true,
      [h.elements[1].id]: true,
    });
  });

  it("locking a populated frame does not add bogus groupIds, keeps Unlock in context menu, and unlocks selecting only the frame (#73)", async () => {
    await render(<Excalidraw />);

    const f1 = API.createElement({
      type: "frame",
      id: "lock-f1",
      x: 100,
      y: 100,
      width: 300,
      height: 200,
    });
    const r1 = API.createElement({
      type: "rectangle",
      id: "lock-r1",
      x: 150,
      y: 150,
      width: 100,
      height: 80,
      backgroundColor: "#ffec99",
      fillStyle: "solid",
      frameId: f1.id,
    });

    API.setElements([r1, f1]);
    API.setSelectedElements([f1]);

    act(() => {
      h.app.actionManager.executeAction(actionToggleElementLock);
    });

    const lockedF1 = h.elements.find((el) => el.id === f1.id)!;
    const lockedR1 = h.elements.find((el) => el.id === r1.id)!;
    expect(lockedF1.locked).toBe(true);
    expect(lockedR1.locked).toBe(true);
    expect(lockedF1.groupIds).toEqual([]);
    expect(lockedR1.groupIds).toEqual([]);
    expect(h.state.lockedMultiSelections).toEqual({});
    expect(h.state.activeLockedId).toBe(f1.id);

    // Left-clicking locked child inside locked frame targets the locked frame
    mouse.clickAt(180, 180);
    expect(h.state.activeLockedId).toBe(f1.id);

    // Right-clicking locked child inside locked frame exposes Unlock and unlocks both
    mouse.rightClickAt(180, 180);
    const unlockItem = queryByTestId(
      UI.queryContextMenu()!,
      "toggleElementLock",
    );
    expect(unlockItem).not.toBe(null);

    fireEvent.click(unlockItem!.querySelector("button")!);

    const unlockedF1 = h.elements.find((el) => el.id === f1.id)!;
    const unlockedR1 = h.elements.find((el) => el.id === r1.id)!;
    expect(unlockedF1.locked).toBe(false);
    expect(unlockedR1.locked).toBe(false);
    expect(h.state.selectedElementIds).toEqual({ [f1.id]: true });
  });

  it("locking a single labeled shape does not add bogus groupIds and unlocking excludes bound text from selectedElementIds (#73)", async () => {
    await render(<Excalidraw />);

    const r1 = API.createElement({
      type: "rectangle",
      id: "lock-labeled-r1",
      x: 100,
      y: 100,
      width: 160,
      height: 80,
    });
    const t1 = API.createElement({
      type: "text",
      id: "lock-labeled-t1",
      x: 120,
      y: 120,
      width: 80,
      height: 25,
      containerId: r1.id,
      text: "hello",
    });
    const r1WithText = {
      ...r1,
      boundElements: [{ id: t1.id, type: "text" as const }],
    };

    API.setElements([r1WithText, t1]);
    API.setSelectedElements([r1WithText]);

    act(() => {
      h.app.actionManager.executeAction(actionToggleElementLock);
    });

    const lockedR1 = h.elements.find((el) => el.id === r1.id)!;
    const lockedT1 = h.elements.find((el) => el.id === t1.id)!;
    expect(lockedR1.locked).toBe(true);
    expect(lockedT1.locked).toBe(true);
    expect(lockedR1.groupIds).toEqual([]);
    expect(lockedT1.groupIds).toEqual([]);
    expect(h.state.lockedMultiSelections).toEqual({});
    expect(h.state.activeLockedId).toBe(r1.id);

    // Unlock via UnlockPopup button
    const unlockPopup =
      h.app.ownerDocument.querySelector<HTMLElement>(".UnlockPopup");
    expect(unlockPopup).not.toBe(null);
    fireEvent.click(unlockPopup!);

    expect(h.elements.find((el) => el.id === r1.id)!.locked).toBe(false);
    expect(h.elements.find((el) => el.id === t1.id)!.locked).toBe(false);
    expect(h.state.selectedElementIds).toEqual({ [r1.id]: true });
    expect(h.state.selectedElementIds[t1.id]).toBeUndefined();
  });

  it("locking a populated frame together with an external labeled shape never leaks temporary groupId to frame children or arrow labels (#73)", async () => {
    await render(<Excalidraw />);

    const f1 = API.createElement({
      type: "frame",
      id: "lock-multi-f1",
      x: 0,
      y: 0,
      width: 250,
      height: 200,
    });
    const a1 = API.createElement({
      type: "arrow",
      id: "lock-multi-a1",
      x: 20,
      y: 40,
      width: 100,
      height: 0,
      frameId: f1.id,
    });
    const a1Text = API.createElement({
      type: "text",
      id: "lock-multi-a1-t",
      x: 40,
      y: 30,
      width: 40,
      height: 20,
      containerId: a1.id,
      frameId: null,
      text: "edge",
    });
    const a1WithText = {
      ...a1,
      boundElements: [{ id: a1Text.id, type: "text" as const }],
    };
    const ext = API.createElement({
      type: "rectangle",
      id: "lock-multi-ext",
      x: 350,
      y: 50,
      width: 120,
      height: 80,
    });
    const extText = API.createElement({
      type: "text",
      id: "lock-multi-ext-t",
      x: 370,
      y: 70,
      width: 60,
      height: 20,
      containerId: ext.id,
      text: "ext",
    });
    const extWithText = {
      ...ext,
      boundElements: [{ id: extText.id, type: "text" as const }],
    };

    API.setElements([a1WithText, a1Text, f1, extWithText, extText]);
    API.setSelectedElements([f1, extWithText]);

    act(() => {
      h.app.actionManager.executeAction(actionToggleElementLock);
    });

    const tempGroupId = h.state.activeLockedId!;
    expect(tempGroupId).toBeTruthy();
    expect(h.state.lockedMultiSelections[tempGroupId]).toBe(true);

    // Frame and external shape (+ its bound text) share tempGroupId; frame children do NOT
    expect(h.elements.find((el) => el.id === f1.id)!.groupIds).toEqual([
      tempGroupId,
    ]);
    expect(h.elements.find((el) => el.id === ext.id)!.groupIds).toEqual([
      tempGroupId,
    ]);
    expect(h.elements.find((el) => el.id === extText.id)!.groupIds).toEqual([
      tempGroupId,
    ]);
    expect(h.elements.find((el) => el.id === a1.id)!.groupIds).toEqual([]);
    expect(h.elements.find((el) => el.id === a1Text.id)!.groupIds).toEqual([]);
    for (const el of h.elements) {
      expect(el.locked).toBe(true);
    }

    // UnlockPopup unlocks all 5 elements, clears tempGroupId, and selects only root units [f1, ext]
    const unlockPopup =
      h.app.ownerDocument.querySelector<HTMLElement>(".UnlockPopup");
    expect(unlockPopup).not.toBe(null);
    fireEvent.click(unlockPopup!);

    for (const el of h.elements) {
      expect(el.locked).toBe(false);
      expect(el.groupIds).toEqual([]);
    }
    expect(h.state.lockedMultiSelections).toEqual({});
    expect(h.state.selectedElementIds).toEqual({
      [f1.id]: true,
      [ext.id]: true,
    });
  });

  it("allows unlocking an individually locked child inside an unlocked frame via context menu (#73)", async () => {
    await render(<Excalidraw />);

    const f1 = API.createElement({
      type: "frame",
      id: "unlocked-f1",
      x: 50,
      y: 50,
      width: 300,
      height: 200,
      locked: false,
    });
    const r1 = API.createElement({
      type: "rectangle",
      id: "locked-child-r1",
      x: 100,
      y: 100,
      width: 100,
      height: 80,
      backgroundColor: "#a5d8ff",
      fillStyle: "solid",
      frameId: f1.id,
      locked: true,
    });

    API.setElements([r1, f1]);

    mouse.rightClickAt(150, 140);
    const unlockItem = queryByTestId(
      UI.queryContextMenu()!,
      "toggleElementLock",
    );
    expect(unlockItem).not.toBe(null);

    fireEvent.click(unlockItem!.querySelector("button")!);

    expect(h.elements.find((el) => el.id === r1.id)!.locked).toBe(false);
    expect(h.state.selectedElementIds).toEqual({ [r1.id]: true });
  });

  it("unlockAllElements excludes bound text and children of unlocked frames from selectedElementIds (#73)", async () => {
    await render(<Excalidraw />);

    const f1 = API.createElement({
      type: "frame",
      id: "uall-f1",
      x: 100,
      y: 100,
      width: 200,
      height: 150,
      locked: true,
    });
    const child = API.createElement({
      type: "rectangle",
      id: "uall-child",
      x: 120,
      y: 120,
      width: 80,
      height: 60,
      frameId: f1.id,
      locked: true,
    });
    const ext = API.createElement({
      type: "rectangle",
      id: "uall-ext",
      x: 400,
      y: 100,
      width: 120,
      height: 80,
      locked: true,
    });
    const extText = API.createElement({
      type: "text",
      id: "uall-ext-t",
      x: 420,
      y: 120,
      width: 50,
      height: 20,
      containerId: ext.id,
      text: "hi",
      locked: true,
    });
    const extWithText = {
      ...ext,
      boundElements: [{ id: extText.id, type: "text" as const }],
    };

    API.setElements([child, f1, extWithText, extText]);

    mouse.rightClickAt(10, 10);
    const item = queryByTestId(UI.queryContextMenu()!, "unlockAllElements");
    expect(item).not.toBe(null);
    fireEvent.click(item!.querySelector("button")!);

    for (const el of h.elements) {
      expect(el.locked).toBe(false);
    }
    expect(h.state.selectedElementIds).toEqual({
      [f1.id]: true,
      [ext.id]: true,
    });
  });
});
