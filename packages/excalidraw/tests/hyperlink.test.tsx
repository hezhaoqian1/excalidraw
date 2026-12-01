import { pointFrom } from "@excalidraw/math";
import { act } from "@testing-library/react";
import { vi } from "vitest";

import { KEYS } from "@excalidraw/common";
import { bindBindingElement, CaptureUpdateAction } from "@excalidraw/element";

import type { LocalPoint } from "@excalidraw/math";
import type {
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  NonDeleted,
} from "@excalidraw/element/types";

import { Excalidraw } from "../index";
import { actionLink } from "../actions/actionLink";
import { actionLinkToElement } from "../actions/actionElementLink";
import { createRedoAction, createUndoAction } from "../actions/actionHistory";

import { API } from "./helpers/api";
import { fireEvent, render, waitFor } from "./test-utils";

const { h } = window;

describe("Hyperlink & ElementLinkDialog invariants (#90)", () => {
  beforeEach(async () => {
    await render(<Excalidraw />);
  });

  it("Trash button in Hyperlink edit mode deletes link without resurrecting on unmount and records Undo/Redo (#90)", async () => {
    const rect = {
      ...API.createElement({
        type: "rectangle",
        id: "s90-trash-rect",
        x: 100,
        y: 100,
        width: 120,
        height: 80,
      }),
      link: "https://example.com",
    };
    API.updateScene({
      elements: [rect],
      appState: {
        width: 1000,
        height: 800,
        selectedElementIds: { [rect.id]: true },
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    // Open Hyperlink editor
    act(() => {
      h.app.actionManager.executeAction(actionLink);
    });
    expect(h.state.showHyperlinkPopup).toBe("editor");

    const removeBtn = await waitFor(() => {
      const btn = h.app.ownerDocument.querySelector(
        ".excalidraw-hyperlinkContainer--remove",
      ) as HTMLButtonElement | null;
      expect(btn).not.toBeNull();
      return btn!;
    });

    // Click Trash while in edit mode: link must stay deleted (NOT resurrected by unmount cleanup)
    fireEvent.click(removeBtn);
    expect(h.state.showHyperlinkPopup).toBe(false);
    expect(h.scene.getNonDeletedElement(rect.id)!.link).toBeNull();

    // Undo restores the deleted link; Redo deletes it again
    const undoAction = createUndoAction(h.history);
    const redoAction = createRedoAction(h.history);
    act(() => {
      h.app.actionManager.executeAction(undoAction);
    });
    expect(h.scene.getNonDeletedElement(rect.id)!.link).toBe(
      "https://example.com",
    );
    act(() => {
      h.app.actionManager.executeAction(redoAction);
    });
    expect(h.scene.getNonDeletedElement(rect.id)!.link).toBeNull();
  });

  it("Hyperlink submit and ElementLinkDialog confirm normalize links, avoid double-confirm on Enter, and record Undo/Redo (#90)", async () => {
    const rect = API.createElement({
      type: "rectangle",
      id: "s90-undo-rect",
      x: 100,
      y: 100,
      width: 120,
      height: 80,
    });
    API.updateScene({
      elements: [rect],
      appState: {
        width: 1000,
        height: 800,
        selectedElementIds: { [rect.id]: true },
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    // 1. Add link via Hyperlink editor and verify Undo/Redo
    act(() => {
      h.app.actionManager.executeAction(actionLink);
    });
    const input = await waitFor(() => {
      const el = h.app.ownerDocument.querySelector(
        ".excalidraw-hyperlinkContainer-input",
      ) as HTMLInputElement | null;
      expect(el).not.toBeNull();
      return el!;
    });
    fireEvent.change(input, { target: { value: "  https://example.com  " } });
    fireEvent.keyDown(input, { key: KEYS.ENTER });
    expect(h.scene.getNonDeletedElement(rect.id)!.link).toBe(
      "https://example.com",
    );

    const undoAction = createUndoAction(h.history);
    const redoAction = createRedoAction(h.history);
    act(() => {
      h.app.actionManager.executeAction(undoAction);
    });
    expect(h.scene.getNonDeletedElement(rect.id)!.link).toBeNull();
    act(() => {
      h.app.actionManager.executeAction(redoAction);
    });
    expect(h.scene.getNonDeletedElement(rect.id)!.link).toBe(
      "https://example.com",
    );

    // 2. Edit link manually via ElementLinkDialog: normalizes link, confirms once on Enter, records Undo/Redo
    act(() => {
      h.app.selection.select(h.scene.getNonDeletedElement(rect.id)!);
      h.app.actionManager.executeAction(actionLinkToElement);
    });
    expect(h.state.openDialog?.name).toBe("elementLinkSelector");

    const dialogInput = await waitFor(() => {
      const el = h.app.ownerDocument.querySelector(
        ".ElementLinkDialog__input-field input",
      ) as HTMLInputElement | null;
      expect(el).not.toBeNull();
      return el!;
    });

    const mutateSpy = vi.spyOn(h.app.scene, "mutateElement");
    fireEvent.change(dialogInput, {
      target: { value: "  https://excalidraw.com  " },
    });
    fireEvent.keyDown(dialogInput, { key: KEYS.ENTER });

    expect(h.state.openDialog).toBeNull();
    expect(h.scene.getNonDeletedElement(rect.id)!.link).toBe(
      "https://excalidraw.com",
    );
    expect(mutateSpy).toHaveBeenCalledTimes(1);
    mutateSpy.mockRestore();

    act(() => {
      h.app.actionManager.executeAction(undoAction);
    });
    expect(h.scene.getNonDeletedElement(rect.id)!.link).toBe(
      "https://example.com",
    );
    act(() => {
      h.app.actionManager.executeAction(redoAction);
    });
    expect(h.scene.getNonDeletedElement(rect.id)!.link).toBe(
      "https://excalidraw.com",
    );
  });

  it("updates bound arrows when Hyperlink resizes an embeddable element for a video URL (#90)", async () => {
    const embeddable = API.createElement({
      type: "embeddable",
      id: "s90-embed",
      x: 100,
      y: 100,
      width: 240,
      height: 200,
    });
    const target = API.createElement({
      type: "rectangle",
      id: "s90-embed-target",
      x: 100,
      y: 400,
      width: 120,
      height: 80,
    });
    const arrow = API.createElement({
      type: "arrow",
      id: "s90-embed-arrow",
      x: 200,
      y: 305,
      width: 0,
      height: 90,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 90)],
    }) as NonDeleted<ExcalidrawArrowElement>;

    API.updateScene({
      elements: [embeddable, target, arrow],
      appState: { width: 1000, height: 800 },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    act(() => {
      const liveArr = h.scene.getNonDeletedElement(
        arrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      bindBindingElement(
        liveArr,
        h.scene.getNonDeletedElement(
          embeddable.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        h.scene,
        h.state.zoom,
      );
      bindBindingElement(
        liveArr,
        h.scene.getNonDeletedElement(
          target.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        h.scene,
        h.state.zoom,
      );
      h.app.selection.select(h.scene.getNonDeletedElement(embeddable.id)!);
    });

    const arrowBefore = h.scene.getNonDeletedElement(
      arrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    const arrowVerBefore = arrowBefore.version;
    const arrowYBefore = arrowBefore.y;

    act(() => {
      h.app.actionManager.executeAction(actionLink);
    });
    const input = await waitFor(() => {
      const el = h.app.ownerDocument.querySelector(
        ".excalidraw-hyperlinkContainer-input",
      ) as HTMLInputElement | null;
      expect(el).not.toBeNull();
      return el!;
    });

    fireEvent.change(input, {
      target: { value: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
    });
    fireEvent.keyDown(input, { key: KEYS.ENTER });

    const resizedEmbed = h.scene.getNonDeletedElement(embeddable.id)!;
    const arrowAfter = h.scene.getNonDeletedElement(
      arrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    expect(resizedEmbed.height).toBeLessThan(200);
    expect(arrowAfter.version).toBeGreaterThan(arrowVerBefore);
    expect(arrowAfter.y).toBeLessThan(arrowYBefore - 40);
  });

  it("blocks link editing, removal, and ElementLinkDialog mutation on locked elements and in viewMode (#90)", async () => {
    const lockedRect = {
      ...API.createElement({
        type: "rectangle",
        id: "s90-locked",
        x: 100,
        y: 100,
        width: 120,
        height: 80,
        locked: true,
      }),
      link: "https://locked.example",
    };
    const unlockedRect = {
      ...API.createElement({
        type: "rectangle",
        id: "s90-unlocked",
        x: 300,
        y: 100,
        width: 120,
        height: 80,
      }),
      link: "https://unlocked.example",
    };
    API.updateScene({
      elements: [lockedRect, unlockedRect],
      appState: { width: 1000, height: 800 },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    // 1. Right-click-selected locked element cannot open Hyperlink editor or ElementLinkDialog
    act(() => {
      h.app.selection.select(lockedRect, { includeLocked: true });
    });
    expect(actionLink.predicate!(h.elements, h.state, h.app.props, h.app)).toBe(
      false,
    );
    expect(
      actionLinkToElement.predicate!(h.elements, h.state, h.app.props, h.app),
    ).toBe(false);
    act(() => {
      h.app.actionManager.executeAction(actionLink);
      h.app.actionManager.executeAction(actionLinkToElement);
    });
    expect(h.state.showHyperlinkPopup).not.toBe("editor");
    expect(h.state.openDialog).toBeNull();

    // Even if popup is forced open on lockedRect, no input or mutation buttons render
    API.setAppState({ showHyperlinkPopup: "editor" });
    expect(
      h.app.ownerDocument.querySelector(".excalidraw-hyperlinkContainer-input"),
    ).toBeNull();
    expect(
      h.app.ownerDocument.querySelector(".excalidraw-hyperlinkContainer--edit"),
    ).toBeNull();
    expect(
      h.app.ownerDocument.querySelector(
        ".excalidraw-hyperlinkContainer--remove",
      ),
    ).toBeNull();
    expect(
      h.app.ownerDocument.querySelector(".excalidraw-hyperlinkContainer-link"),
    ).not.toBeNull();

    // Even if ElementLinkDialog is forced open targeting lockedRect, confirm refuses to mutate it
    API.setAppState({
      showHyperlinkPopup: false,
      openDialog: {
        name: "elementLinkSelector",
        sourceElementId: lockedRect.id,
      },
    });
    const dialogInput = await waitFor(() => {
      const el = h.app.ownerDocument.querySelector(
        ".ElementLinkDialog__input-field input",
      ) as HTMLInputElement | null;
      expect(el).not.toBeNull();
      return el!;
    });
    fireEvent.change(dialogInput, {
      target: { value: "https://hijacked.example" },
    });
    fireEvent.keyDown(dialogInput, { key: KEYS.ENTER });
    expect(h.scene.getNonDeletedElement(lockedRect.id)!.link).toBe(
      "https://locked.example",
    );

    // 2. View mode blocks actionLink and actionLinkToElement on unlocked element too
    API.setAppState({ viewModeEnabled: true });
    act(() => {
      h.app.selection.select(unlockedRect);
    });
    expect(actionLink.predicate!(h.elements, h.state, h.app.props, h.app)).toBe(
      false,
    );
    expect(
      actionLinkToElement.predicate!(h.elements, h.state, h.app.props, h.app),
    ).toBe(false);
  });

  it("syncs editor input after Undo on Ctrl+K reopen and discards aborted draft when switching to ElementLinkDialog (red-team #90)", async () => {
    const rect = {
      ...API.createElement({
        type: "rectangle",
        id: "s90-rt-rect",
        x: 100,
        y: 100,
        width: 120,
        height: 80,
      }),
      link: "https://original.example",
    };
    API.updateScene({
      elements: [rect],
      appState: {
        width: 1000,
        height: 800,
        selectedElementIds: { [rect.id]: true },
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    // 1. Blocker 1: Edit link -> Enter ("info" popup stays mounted) -> Undo -> reopen via actionLink (Ctrl+K)
    act(() => {
      h.app.actionManager.executeAction(actionLink);
    });
    const input1 = await waitFor(() => {
      const el = h.app.ownerDocument.querySelector(
        ".excalidraw-hyperlinkContainer-input",
      ) as HTMLInputElement | null;
      expect(el).not.toBeNull();
      return el!;
    });
    fireEvent.change(input1, { target: { value: "https://updated.example" } });
    fireEvent.keyDown(input1, { key: KEYS.ENTER });
    expect(h.state.showHyperlinkPopup).toBe("info");
    expect(h.scene.getNonDeletedElement(rect.id)!.link).toBe(
      "https://updated.example",
    );

    const undoAction = createUndoAction(h.history);
    act(() => {
      h.app.actionManager.executeAction(undoAction);
    });
    expect(h.scene.getNonDeletedElement(rect.id)!.link).toBe(
      "https://original.example",
    );

    // Reopen via actionLink (Ctrl+K path, NOT onEdit button): input MUST show live link, not undone URL
    act(() => {
      h.app.actionManager.executeAction(actionLink);
    });
    const input2 = await waitFor(() => {
      const el = h.app.ownerDocument.querySelector(
        ".excalidraw-hyperlinkContainer-input",
      ) as HTMLInputElement | null;
      expect(el).not.toBeNull();
      return el!;
    });
    expect(input2.value).toBe("https://original.example");

    // 2. Blocker 2: Typing a half-baked draft then clicking "Link to element" & canceling must NOT mutate rect.link
    const verBeforeDialog = h.scene.getNonDeletedElement(rect.id)!.version;
    fireEvent.change(input2, { target: { value: "https://half-typed" } });
    const linkToElBtn = h.app.ownerDocument.querySelector(
      '.excalidraw-hyperlinkContainer__buttons button[aria-label="Link to object"]',
    ) as HTMLButtonElement | null;
    expect(linkToElBtn).not.toBeNull();
    fireEvent.click(linkToElBtn!);

    expect(h.state.openDialog?.name).toBe("elementLinkSelector");
    expect(h.scene.getNonDeletedElement(rect.id)!.link).toBe(
      "https://original.example",
    );
    expect(h.scene.getNonDeletedElement(rect.id)!.version).toBe(
      verBeforeDialog,
    );

    // Canceling ElementLinkDialog leaves rect.link intact
    act(() => {
      h.app.ownerWindow.dispatchEvent(
        new h.app.ownerWindow.KeyboardEvent("keydown", {
          key: KEYS.ESCAPE,
          bubbles: true,
        }),
      );
    });
    expect(h.state.openDialog).toBeNull();
    expect(h.scene.getNonDeletedElement(rect.id)!.link).toBe(
      "https://original.example",
    );
  });
});
