import { vi } from "vitest";
import { CaptureUpdateAction } from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";

import type { LocalPoint } from "@excalidraw/math";
import type {
  ExcalidrawArrowElement,
  ExcalidrawRectangleElement,
  ExcalidrawTextElement,
} from "@excalidraw/element/types";

import { Excalidraw } from "../index";
import * as StaticScene from "../renderer/staticScene";

import { API } from "./helpers/api";
import { Keyboard, Pointer, UI } from "./helpers/ui";
import { act, mockBoundingClientRect, render, waitFor } from "./test-utils";

const mouse = new Pointer("mouse");

describe("Eraser tool", () => {
  beforeEach(async () => {
    localStorage.clear();
    mockBoundingClientRect({
      width: 1000,
      height: 1000,
      x: 0,
      left: 0,
      y: 0,
      top: 0,
      right: 1000,
      bottom: 1000,
    });
    await render(<Excalidraw handleKeyboardGlobally={true} />);
    await waitFor(() => {
      expect(window.h.state.width).toBe(1000);
      expect(window.h.state.height).toBe(1000);
    });
  });

  it("erasing an arrow with dangling or null-boundElements target does not throw", () => {
    const { h } = window;
    const rectNullBound = API.createElement({
      type: "rectangle",
      id: "rect-null-bound",
      x: 300,
      y: 100,
      width: 100,
      height: 80,
      boundElements: null,
    });
    const arrow = API.createElement({
      type: "arrow",
      id: "dangling-arrow",
      x: 100,
      y: 140,
      width: 200,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
      startBinding: {
        elementId: "missing-target-id",
        fixedPoint: [1, 0.5],
        mode: "orbit",
      },
      endBinding: {
        elementId: rectNullBound.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      },
    });

    API.updateScene({
      elements: [rectNullBound, arrow],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    UI.clickTool("eraser");

    expect(() => {
      mouse.downAt(200, 100);
      mouse.moveTo(200, 180);
      mouse.upAt(200, 180);
    }).not.toThrow();

    expect(h.elements.find((el) => el.id === arrow.id)?.isDeleted).toBe(true);
    expect(h.elements.find((el) => el.id === rectNullBound.id)?.isDeleted).toBe(
      false,
    );
  });

  it("erasing a populated frame cleans external bindings, deletes frameId:null arrow labels, skips tombstones, and restores on Undo", () => {
    const { h } = window;

    const frame = API.createElement({
      type: "frame",
      id: "f1",
      x: 50,
      y: 50,
      width: 300,
      height: 250,
    });
    const framedRect = API.createElement({
      type: "rectangle",
      id: "framed-rect",
      x: 80,
      y: 100,
      width: 80,
      height: 60,
      frameId: frame.id,
      boundElements: [{ id: "ext-arrow", type: "arrow" }],
    });
    const externalArrow = API.createElement({
      type: "arrow",
      id: "ext-arrow",
      x: 160,
      y: 130,
      width: 280,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(280, 0)],
      startBinding: {
        elementId: framedRect.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      },
    });
    const externalRect = API.createElement({
      type: "rectangle",
      id: "ext-rect",
      x: 450,
      y: 180,
      width: 100,
      height: 80,
      boundElements: [{ id: "framed-arrow", type: "arrow" }],
    });
    const framedArrow = API.createElement({
      type: "arrow",
      id: "framed-arrow",
      x: 100,
      y: 220,
      width: 350,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(350, 0)],
      frameId: frame.id,
      endBinding: {
        elementId: externalRect.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      },
      boundElements: [{ id: "framed-arrow-label", type: "text" }],
    });
    const framedArrowLabel = API.createElement({
      type: "text",
      id: "framed-arrow-label",
      x: 240,
      y: 205,
      width: 60,
      height: 25,
      text: "label",
      containerId: framedArrow.id,
      frameId: null,
    });
    const tombstone = API.createElement({
      type: "rectangle",
      id: "tombstone-child",
      x: 120,
      y: 120,
      width: 40,
      height: 40,
      frameId: frame.id,
      isDeleted: true,
    });

    API.updateScene({
      elements: [
        framedRect,
        framedArrow,
        tombstone,
        frame,
        framedArrowLabel,
        externalArrow,
        externalRect,
      ],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    const tombstoneVersionBefore = h.elements.find(
      (el) => el.id === tombstone.id,
    )!.version;

    UI.clickTool("eraser");

    // Drag across top edge of frame (y = 50, x = 150) without hitting children
    mouse.downAt(150, 20);
    mouse.moveTo(150, 70);
    mouse.upAt(150, 70);

    expect(h.elements.find((el) => el.id === frame.id)?.isDeleted).toBe(true);
    expect(h.elements.find((el) => el.id === framedRect.id)?.isDeleted).toBe(
      true,
    );
    expect(h.elements.find((el) => el.id === framedArrow.id)?.isDeleted).toBe(
      true,
    );
    expect(
      h.elements.find((el) => el.id === framedArrowLabel.id)?.isDeleted,
    ).toBe(true);

    const extArrowAfter = h.elements.find(
      (el) => el.id === externalArrow.id,
    ) as ExcalidrawArrowElement;
    expect(extArrowAfter.isDeleted).toBe(false);
    expect(extArrowAfter.startBinding).toBeNull();

    const extRectAfter = h.elements.find(
      (el) => el.id === externalRect.id,
    ) as ExcalidrawRectangleElement;
    expect(extRectAfter.isDeleted).toBe(false);
    expect(
      extRectAfter.boundElements?.some((b) => b.id === framedArrow.id) ?? false,
    ).toBe(false);

    const tombstoneAfter = h.elements.find((el) => el.id === tombstone.id)!;
    expect(tombstoneAfter.isDeleted).toBe(true);
    expect(tombstoneAfter.version).toBe(tombstoneVersionBefore);

    // Undo restores all erased elements and external bindings
    act(() => {
      Keyboard.undo();
    });

    expect(h.elements.find((el) => el.id === frame.id)?.isDeleted).toBe(false);
    expect(h.elements.find((el) => el.id === framedRect.id)?.isDeleted).toBe(
      false,
    );
    expect(h.elements.find((el) => el.id === framedArrow.id)?.isDeleted).toBe(
      false,
    );
    expect(
      h.elements.find((el) => el.id === framedArrowLabel.id)?.isDeleted,
    ).toBe(false);

    const extArrowUndone = h.elements.find(
      (el) => el.id === externalArrow.id,
    ) as ExcalidrawArrowElement;
    expect(extArrowUndone.startBinding?.elementId).toBe(framedRect.id);

    const extRectUndone = h.elements.find(
      (el) => el.id === externalRect.id,
    ) as ExcalidrawRectangleElement;
    expect(
      extRectUndone.boundElements?.some((b) => b.id === framedArrow.id),
    ).toBe(true);
  });

  it("drag-erasing an unlocked member of a mixed-lock group preserves locked siblings", () => {
    const { h } = window;
    const unlockedRect = API.createElement({
      type: "rectangle",
      id: "group-unlocked",
      x: 50,
      y: 100,
      width: 80,
      height: 80,
      backgroundColor: "red",
      fillStyle: "solid",
      groupIds: ["g1"],
    });
    const lockedSibling = API.createElement({
      type: "rectangle",
      id: "group-locked",
      x: 250,
      y: 100,
      width: 80,
      height: 80,
      backgroundColor: "blue",
      fillStyle: "solid",
      groupIds: ["g1"],
      locked: true,
    });
    const ungroupedRect = API.createElement({
      type: "rectangle",
      id: "ungrouped",
      x: 50,
      y: 250,
      width: 80,
      height: 80,
      backgroundColor: "green",
      fillStyle: "solid",
      groupIds: [],
    });

    API.updateScene({
      elements: [unlockedRect, lockedSibling, ungroupedRect],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    UI.clickTool("eraser");

    mouse.downAt(90, 80);
    mouse.moveTo(90, 290);
    mouse.upAt(90, 290);

    expect(h.elements.find((el) => el.id === unlockedRect.id)?.isDeleted).toBe(
      true,
    );
    expect(h.elements.find((el) => el.id === ungroupedRect.id)?.isDeleted).toBe(
      true,
    );
    expect(h.elements.find((el) => el.id === lockedSibling.id)?.isDeleted).toBe(
      false,
    );
  });

  it("erasing an unlocked frame detaches locked children (frameId: null) instead of deleting them, and Undo restores frameId", () => {
    const { h } = window;
    const frame = API.createElement({
      type: "frame",
      id: "f-mixed",
      x: 50,
      y: 50,
      width: 300,
      height: 220,
    });
    const unlockedChild = API.createElement({
      type: "rectangle",
      id: "child-unlocked",
      x: 80,
      y: 110,
      width: 60,
      height: 60,
      frameId: frame.id,
    });
    const lockedChild = API.createElement({
      type: "rectangle",
      id: "child-locked",
      x: 200,
      y: 110,
      width: 80,
      height: 60,
      frameId: frame.id,
      locked: true,
      boundElements: [{ id: "child-locked-text", type: "text" }],
    });
    const lockedChildText = API.createElement({
      type: "text",
      id: "child-locked-text",
      x: 220,
      y: 130,
      width: 40,
      height: 20,
      text: "keep",
      frameId: frame.id,
      containerId: lockedChild.id,
      locked: true,
    });

    API.updateScene({
      elements: [unlockedChild, lockedChild, lockedChildText, frame],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    UI.clickTool("eraser");

    // Drag across top edge of frame
    mouse.downAt(150, 20);
    mouse.moveTo(150, 70);
    mouse.upAt(150, 70);

    expect(h.elements.find((el) => el.id === frame.id)?.isDeleted).toBe(true);
    expect(h.elements.find((el) => el.id === unlockedChild.id)?.isDeleted).toBe(
      true,
    );

    const lockedAfter = h.elements.find((el) => el.id === lockedChild.id)!;
    const lockedTextAfter = h.elements.find(
      (el) => el.id === lockedChildText.id,
    ) as ExcalidrawTextElement;
    expect(lockedAfter.isDeleted).toBe(false);
    expect(lockedAfter.frameId).toBeNull();
    expect(lockedTextAfter.isDeleted).toBe(false);
    expect(lockedTextAfter.frameId).toBeNull();
    expect(lockedTextAfter.containerId).toBe(lockedChild.id);

    act(() => {
      Keyboard.undo();
    });

    expect(h.elements.find((el) => el.id === frame.id)?.isDeleted).toBe(false);
    expect(h.elements.find((el) => el.id === unlockedChild.id)?.isDeleted).toBe(
      false,
    );
    expect(h.elements.find((el) => el.id === lockedChild.id)?.frameId).toBe(
      frame.id,
    );
    expect(h.elements.find((el) => el.id === lockedChildText.id)?.frameId).toBe(
      frame.id,
    );
  });

  it("click-erasing expands unlocked groups consistently with drag-erasing while skipping locked siblings", () => {
    const { h } = window;
    const gRect1 = API.createElement({
      type: "rectangle",
      id: "click-g1",
      x: 60,
      y: 60,
      width: 80,
      height: 80,
      backgroundColor: "red",
      fillStyle: "solid",
      groupIds: ["click-group"],
    });
    const gRect2 = API.createElement({
      type: "rectangle",
      id: "click-g2",
      x: 240,
      y: 60,
      width: 80,
      height: 80,
      backgroundColor: "blue",
      fillStyle: "solid",
      groupIds: ["click-group"],
    });
    const gLocked = API.createElement({
      type: "rectangle",
      id: "click-g-locked",
      x: 420,
      y: 60,
      width: 80,
      height: 80,
      backgroundColor: "green",
      fillStyle: "solid",
      groupIds: ["click-group"],
      locked: true,
    });

    API.updateScene({
      elements: [gRect1, gRect2, gLocked],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    UI.clickTool("eraser");

    // Zero-distance click on gRect1
    mouse.clickAt(100, 100);

    expect(h.elements.find((el) => el.id === gRect1.id)?.isDeleted).toBe(true);
    expect(h.elements.find((el) => el.id === gRect2.id)?.isDeleted).toBe(true);
    expect(h.elements.find((el) => el.id === gLocked.id)?.isDeleted).toBe(
      false,
    );
  });

  it("drag-erasing an arrow's bound label expands the arrow's group and protects a locked container when hitting unlocked text", () => {
    const { h } = window;
    const groupedArrow = API.createElement({
      type: "arrow",
      id: "grouped-arrow",
      x: 60,
      y: 120,
      width: 200,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
      groupIds: ["arrow-group"],
      boundElements: [{ id: "grouped-arrow-label", type: "text" }],
    });
    const groupedArrowLabel = API.createElement({
      type: "text",
      id: "grouped-arrow-label",
      x: 130,
      y: 105,
      width: 60,
      height: 30,
      text: "hello",
      containerId: groupedArrow.id,
      groupIds: [],
    });
    const groupedPartner = API.createElement({
      type: "rectangle",
      id: "grouped-partner",
      x: 350,
      y: 80,
      width: 80,
      height: 80,
      groupIds: ["arrow-group"],
    });

    const lockedContainer = API.createElement({
      type: "rectangle",
      id: "locked-container",
      x: 60,
      y: 260,
      width: 120,
      height: 80,
      locked: true,
      boundElements: [{ id: "unlocked-text-in-locked", type: "text" }],
    });
    const unlockedTextInLocked = API.createElement({
      type: "text",
      id: "unlocked-text-in-locked",
      x: 90,
      y: 285,
      width: 60,
      height: 30,
      text: "free",
      containerId: lockedContainer.id,
      locked: false,
    });

    API.updateScene({
      elements: [
        groupedArrow,
        groupedArrowLabel,
        groupedPartner,
        lockedContainer,
        unlockedTextInLocked,
      ],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    UI.clickTool("eraser");

    // Drag across groupedArrowLabel (not hitting groupedPartner)
    mouse.downAt(160, 95);
    mouse.moveTo(160, 145);
    mouse.upAt(160, 145);

    expect(h.elements.find((el) => el.id === groupedArrow.id)?.isDeleted).toBe(
      true,
    );
    expect(
      h.elements.find((el) => el.id === groupedArrowLabel.id)?.isDeleted,
    ).toBe(true);
    expect(
      h.elements.find((el) => el.id === groupedPartner.id)?.isDeleted,
    ).toBe(true);

    // Drag across unlockedTextInLocked -> unified #91a effective-lock policy:
    // bound text of a locked container is effectively locked, so neither the
    // text nor lockedContainer.boundElements is mutated.
    const lockedVersionBefore = h.elements.find(
      (el) => el.id === lockedContainer.id,
    )!.version;
    const textVersionBefore = h.elements.find(
      (el) => el.id === unlockedTextInLocked.id,
    )!.version;
    const undoLenBefore = API.getUndoStack().length;

    mouse.downAt(120, 275);
    mouse.moveTo(120, 325);
    mouse.upAt(120, 325);

    const lockedContainerAfter = h.elements.find(
      (el) => el.id === lockedContainer.id,
    )!;
    const unlockedTextAfter = h.elements.find(
      (el) => el.id === unlockedTextInLocked.id,
    ) as ExcalidrawTextElement;
    expect(lockedContainerAfter.isDeleted).toBe(false);
    expect(lockedContainerAfter.version).toBe(lockedVersionBefore);
    expect(lockedContainerAfter.boundElements).toEqual([
      { id: unlockedTextInLocked.id, type: "text" },
    ]);
    expect(unlockedTextAfter.isDeleted).toBe(false);
    expect(unlockedTextAfter.version).toBe(textVersionBefore);
    expect(unlockedTextAfter.containerId).toBe(lockedContainer.id);
    expect(API.getUndoStack().length).toBe(undoLenBefore);
  });

  it("Alt-dragging restores a grouped arrow, its bound label, and its unlocked sibling without erasing them", () => {
    const { h } = window;
    const groupedArrow = API.createElement({
      type: "arrow",
      id: "alt-arrow",
      x: 60,
      y: 120,
      width: 200,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
      groupIds: ["alt-group"],
      boundElements: [{ id: "alt-arrow-label", type: "text" }],
    });
    const groupedArrowLabel = API.createElement({
      type: "text",
      id: "alt-arrow-label",
      x: 130,
      y: 105,
      width: 60,
      height: 30,
      text: "keep",
      containerId: groupedArrow.id,
      groupIds: [],
    });
    const groupedPartner = API.createElement({
      type: "rectangle",
      id: "alt-partner",
      x: 350,
      y: 80,
      width: 80,
      height: 80,
      groupIds: ["alt-group"],
    });

    API.updateScene({
      elements: [groupedArrow, groupedArrowLabel, groupedPartner],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    UI.clickTool("eraser");

    // Drag across label to mark the whole group pending erasure
    mouse.downAt(160, 95);
    mouse.moveTo(160, 145);

    // Alt-drag back across the label to restore the whole group before pointerup
    Keyboard.withModifierKeys({ alt: true }, () => {
      mouse.moveTo(160, 95);
    });
    mouse.upAt(160, 95);

    expect(h.elements.find((el) => el.id === groupedArrow.id)?.isDeleted).toBe(
      false,
    );
    expect(
      h.elements.find((el) => el.id === groupedArrowLabel.id)?.isDeleted,
    ).toBe(false);
    expect(
      h.elements.find((el) => el.id === groupedPartner.id)?.isDeleted,
    ).toBe(false);
  });

  it("switching tools mid-eraser-drag clears elementsPendingErasure and immediately re-renders static canvas at full opacity", () => {
    const { h } = window;
    const rect = API.createElement({
      type: "rectangle",
      id: "tool-switch-rect",
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      backgroundColor: "red",
      fillStyle: "solid",
    });

    API.updateScene({
      elements: [rect],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    const staticRenderSpy = vi.spyOn(StaticScene, "renderStaticScene");
    try {
      UI.clickTool("eraser");
      staticRenderSpy.mockClear();

      mouse.downAt(80, 150);
      mouse.moveTo(150, 150);

      const midDragCall = staticRenderSpy.mock.calls.at(-1)?.[0];
      expect(
        midDragCall?.renderConfig.elementsPendingErasure.has(rect.id),
      ).toBe(true);

      // Switch away from eraser tool before pointerup
      act(() => {
        h.app.setActiveTool({ type: "selection" });
      });

      // Immediately after tool switch (before pointerup), static canvas must
      // already have re-rendered with an empty elementsPendingErasure set.
      const afterToolSwitchCall = staticRenderSpy.mock.calls.at(-1)?.[0];
      expect(
        afterToolSwitchCall?.renderConfig.elementsPendingErasure.size,
      ).toBe(0);

      mouse.upAt(150, 150);

      expect(h.elements.find((el) => el.id === rect.id)?.isDeleted).toBe(false);
      const afterPointerUpCall = staticRenderSpy.mock.calls.at(-1)?.[0];
      expect(afterPointerUpCall?.renderConfig.elementsPendingErasure.size).toBe(
        0,
      );
    } finally {
      staticRenderSpy.mockRestore();
    }
  });

  it("blocks drag-erase and click-erase (including preview dimming and Undo entries) on unlocked children and arrow labels inside a locked frame", () => {
    const { h } = window;
    const lockedFrame = API.createElement({
      type: "frame",
      id: "lf-101",
      x: 40,
      y: 40,
      width: 400,
      height: 300,
      locked: true,
    });
    const unlockedChild = API.createElement({
      type: "rectangle",
      id: "lf-101-rect",
      x: 80,
      y: 80,
      width: 100,
      height: 80,
      backgroundColor: "red",
      fillStyle: "solid",
      frameId: lockedFrame.id,
      locked: false,
    });
    const framedArrow = API.createElement({
      type: "arrow",
      id: "lf-101-arrow",
      x: 80,
      y: 240,
      width: 240,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(240, 0)],
      frameId: lockedFrame.id,
      locked: false,
      boundElements: [{ id: "lf-101-arrow-label", type: "text" }],
    });
    const framedArrowLabel = API.createElement({
      type: "text",
      id: "lf-101-arrow-label",
      x: 170,
      y: 225,
      width: 60,
      height: 30,
      text: "label",
      containerId: framedArrow.id,
      frameId: null,
      locked: false,
    });

    API.updateScene({
      elements: [unlockedChild, framedArrow, lockedFrame, framedArrowLabel],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    const childVersionBefore = h.elements.find(
      (el) => el.id === unlockedChild.id,
    )!.version;
    const arrowVersionBefore = h.elements.find(
      (el) => el.id === framedArrow.id,
    )!.version;
    const labelVersionBefore = h.elements.find(
      (el) => el.id === framedArrowLabel.id,
    )!.version;
    const undoLenBefore = API.getUndoStack().length;

    const staticRenderSpy = vi.spyOn(StaticScene, "renderStaticScene");
    try {
      UI.clickTool("eraser");
      staticRenderSpy.mockClear();

      // Drag across unlockedChild and framedArrowLabel inside lockedFrame
      mouse.downAt(60, 120);
      mouse.moveTo(200, 120);
      mouse.moveTo(200, 260);

      // Neither element may be marked pending erasure mid-drag
      for (const call of staticRenderSpy.mock.calls) {
        expect(call[0].renderConfig.elementsPendingErasure.size).toBe(0);
      }

      mouse.upAt(200, 260);

      // Click-erase directly on unlockedChild and framedArrowLabel
      mouse.clickAt(130, 120);
      mouse.clickAt(200, 240);

      const childAfter = h.elements.find((el) => el.id === unlockedChild.id)!;
      const arrowAfter = h.elements.find((el) => el.id === framedArrow.id)!;
      const labelAfter = h.elements.find(
        (el) => el.id === framedArrowLabel.id,
      ) as ExcalidrawTextElement;

      expect(childAfter.isDeleted).toBe(false);
      expect(childAfter.version).toBe(childVersionBefore);
      expect(childAfter.frameId).toBe(lockedFrame.id);
      expect(arrowAfter.isDeleted).toBe(false);
      expect(arrowAfter.version).toBe(arrowVersionBefore);
      expect(labelAfter.isDeleted).toBe(false);
      expect(labelAfter.version).toBe(labelVersionBefore);
      expect(labelAfter.containerId).toBe(framedArrow.id);
      expect(API.getUndoStack().length).toBe(undoLenBefore);
    } finally {
      staticRenderSpy.mockRestore();
    }
  });

  it("erasing an external unlocked group sibling deletes only the external sibling and spares group siblings in locked frames or with locked bound text", () => {
    const { h } = window;
    const lockedFrame = API.createElement({
      type: "frame",
      id: "grp-lf-101",
      x: 300,
      y: 40,
      width: 200,
      height: 200,
      locked: true,
    });
    const extSiblingDrag = API.createElement({
      type: "rectangle",
      id: "grp-ext-drag",
      x: 40,
      y: 60,
      width: 80,
      height: 80,
      backgroundColor: "red",
      fillStyle: "solid",
      groupIds: ["g-101-drag"],
    });
    const framedSiblingDrag = API.createElement({
      type: "rectangle",
      id: "grp-framed-drag",
      x: 340,
      y: 80,
      width: 80,
      height: 80,
      backgroundColor: "blue",
      fillStyle: "solid",
      frameId: lockedFrame.id,
      groupIds: ["g-101-drag"],
      locked: false,
    });
    const containerSiblingDrag = API.createElement({
      type: "rectangle",
      id: "grp-ctr-drag",
      x: 40,
      y: 220,
      width: 100,
      height: 80,
      groupIds: ["g-101-drag"],
      boundElements: [{ id: "grp-ctr-locked-lbl", type: "text" }],
      locked: false,
    });
    const containerLockedLabel = API.createElement({
      type: "text",
      id: "grp-ctr-locked-lbl",
      x: 60,
      y: 245,
      width: 60,
      height: 30,
      text: "pinned",
      containerId: containerSiblingDrag.id,
      groupIds: ["g-101-drag"],
      locked: true,
    });

    const extSiblingClick = API.createElement({
      type: "rectangle",
      id: "grp-ext-click",
      x: 40,
      y: 380,
      width: 80,
      height: 80,
      backgroundColor: "green",
      fillStyle: "solid",
      groupIds: ["g-101-click"],
    });
    const framedSiblingClick = API.createElement({
      type: "rectangle",
      id: "grp-framed-click",
      x: 340,
      y: 170,
      width: 60,
      height: 50,
      backgroundColor: "yellow",
      fillStyle: "solid",
      frameId: lockedFrame.id,
      groupIds: ["g-101-click"],
      locked: false,
    });

    API.updateScene({
      elements: [
        extSiblingDrag,
        framedSiblingDrag,
        framedSiblingClick,
        lockedFrame,
        containerSiblingDrag,
        containerLockedLabel,
        extSiblingClick,
      ],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    const framedDragVersionBefore = h.elements.find(
      (el) => el.id === framedSiblingDrag.id,
    )!.version;
    const ctrDragVersionBefore = h.elements.find(
      (el) => el.id === containerSiblingDrag.id,
    )!.version;
    const lblVersionBefore = h.elements.find(
      (el) => el.id === containerLockedLabel.id,
    )!.version;

    UI.clickTool("eraser");

    // Drag across extSiblingDrag
    mouse.downAt(20, 100);
    mouse.moveTo(140, 100);
    mouse.upAt(140, 100);

    expect(
      h.elements.find((el) => el.id === extSiblingDrag.id)?.isDeleted,
    ).toBe(true);
    const framedDragAfter = h.elements.find(
      (el) => el.id === framedSiblingDrag.id,
    )!;
    const ctrDragAfter = h.elements.find(
      (el) => el.id === containerSiblingDrag.id,
    )!;
    const lblAfter = h.elements.find(
      (el) => el.id === containerLockedLabel.id,
    ) as ExcalidrawTextElement;

    expect(framedDragAfter.isDeleted).toBe(false);
    expect(framedDragAfter.version).toBe(framedDragVersionBefore);
    expect(ctrDragAfter.isDeleted).toBe(false);
    expect(ctrDragAfter.version).toBe(ctrDragVersionBefore);
    expect(lblAfter.isDeleted).toBe(false);
    expect(lblAfter.version).toBe(lblVersionBefore);
    expect(lblAfter.containerId).toBe(containerSiblingDrag.id);

    // Click-erase extSiblingClick
    mouse.clickAt(80, 420);

    expect(
      h.elements.find((el) => el.id === extSiblingClick.id)?.isDeleted,
    ).toBe(true);
    expect(
      h.elements.find((el) => el.id === framedSiblingClick.id)?.isDeleted,
    ).toBe(false);
  });

  it("blocks erasing unlocked containers/arrows with locked bound text (drag, click, and unlocked-frame cascade detach)", () => {
    const { h } = window;
    const rectWithLockedText = API.createElement({
      type: "rectangle",
      id: "rect-locked-lbl-101",
      x: 50,
      y: 50,
      width: 120,
      height: 80,
      backgroundColor: "red",
      fillStyle: "solid",
      boundElements: [{ id: "locked-lbl-rect-101", type: "text" }],
      locked: false,
    });
    const lockedRectLabel = API.createElement({
      type: "text",
      id: "locked-lbl-rect-101",
      x: 80,
      y: 75,
      width: 60,
      height: 30,
      text: "locked",
      containerId: rectWithLockedText.id,
      locked: true,
    });

    const arrowWithLockedText = API.createElement({
      type: "arrow",
      id: "arrow-locked-lbl-101",
      x: 50,
      y: 200,
      width: 200,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
      boundElements: [{ id: "locked-lbl-arrow-101", type: "text" }],
      locked: false,
    });
    const lockedArrowLabel = API.createElement({
      type: "text",
      id: "locked-lbl-arrow-101",
      x: 120,
      y: 185,
      width: 60,
      height: 30,
      text: "pinned",
      containerId: arrowWithLockedText.id,
      locked: true,
    });

    // Unlocked frame containing a normal child + an unlocked container with locked bound text
    const unlockedFrame = API.createElement({
      type: "frame",
      id: "uf-101",
      x: 350,
      y: 50,
      width: 300,
      height: 240,
      locked: false,
    });
    const normalChild = API.createElement({
      type: "rectangle",
      id: "uf-normal-child",
      x: 380,
      y: 100,
      width: 60,
      height: 60,
      frameId: unlockedFrame.id,
      locked: false,
    });
    const framedCtrWithLockedText = API.createElement({
      type: "rectangle",
      id: "uf-ctr-locked-lbl",
      x: 490,
      y: 100,
      width: 120,
      height: 80,
      frameId: unlockedFrame.id,
      boundElements: [{ id: "uf-locked-lbl", type: "text" }],
      locked: false,
    });
    const framedLockedLabel = API.createElement({
      type: "text",
      id: "uf-locked-lbl",
      x: 520,
      y: 125,
      width: 60,
      height: 30,
      text: "stay",
      frameId: unlockedFrame.id,
      containerId: framedCtrWithLockedText.id,
      locked: true,
    });

    API.updateScene({
      elements: [
        rectWithLockedText,
        lockedRectLabel,
        arrowWithLockedText,
        lockedArrowLabel,
        normalChild,
        framedCtrWithLockedText,
        framedLockedLabel,
        unlockedFrame,
      ],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    const rectVerBefore = h.elements.find(
      (el) => el.id === rectWithLockedText.id,
    )!.version;
    const rectLblVerBefore = h.elements.find(
      (el) => el.id === lockedRectLabel.id,
    )!.version;
    const arrowVerBefore = h.elements.find(
      (el) => el.id === arrowWithLockedText.id,
    )!.version;
    const arrowLblVerBefore = h.elements.find(
      (el) => el.id === lockedArrowLabel.id,
    )!.version;
    const undoLenBefore = API.getUndoStack().length;

    const staticRenderSpy = vi.spyOn(StaticScene, "renderStaticScene");
    try {
      UI.clickTool("eraser");
      staticRenderSpy.mockClear();

      // Drag across rectWithLockedText and arrowWithLockedText
      mouse.downAt(30, 90);
      mouse.moveTo(190, 90);
      mouse.moveTo(150, 220);

      for (const call of staticRenderSpy.mock.calls) {
        expect(call[0].renderConfig.elementsPendingErasure.size).toBe(0);
      }
      mouse.upAt(150, 220);

      // Click-erase directly on rectWithLockedText and arrowWithLockedText
      mouse.clickAt(110, 90);
      mouse.clickAt(100, 200);

      const rectAfter = h.elements.find(
        (el) => el.id === rectWithLockedText.id,
      )!;
      const rectLblAfter = h.elements.find(
        (el) => el.id === lockedRectLabel.id,
      ) as ExcalidrawTextElement;
      const arrowAfter = h.elements.find(
        (el) => el.id === arrowWithLockedText.id,
      )!;
      const arrowLblAfter = h.elements.find(
        (el) => el.id === lockedArrowLabel.id,
      ) as ExcalidrawTextElement;

      expect(rectAfter.isDeleted).toBe(false);
      expect(rectAfter.version).toBe(rectVerBefore);
      expect(rectLblAfter.isDeleted).toBe(false);
      expect(rectLblAfter.version).toBe(rectLblVerBefore);
      expect(rectLblAfter.containerId).toBe(rectWithLockedText.id);

      expect(arrowAfter.isDeleted).toBe(false);
      expect(arrowAfter.version).toBe(arrowVerBefore);
      expect(arrowLblAfter.isDeleted).toBe(false);
      expect(arrowLblAfter.version).toBe(arrowLblVerBefore);
      expect(arrowLblAfter.containerId).toBe(arrowWithLockedText.id);
      expect(API.getUndoStack().length).toBe(undoLenBefore);
    } finally {
      staticRenderSpy.mockRestore();
    }

    // Erasing unlockedFrame deletes unlockedFrame & normalChild, and detaches
    // framedCtrWithLockedText + framedLockedLabel without breaking their binding
    mouse.downAt(450, 20);
    mouse.moveTo(450, 70);
    mouse.upAt(450, 70);

    expect(h.elements.find((el) => el.id === unlockedFrame.id)?.isDeleted).toBe(
      true,
    );
    expect(h.elements.find((el) => el.id === normalChild.id)?.isDeleted).toBe(
      true,
    );

    const detachedCtr = h.elements.find(
      (el) => el.id === framedCtrWithLockedText.id,
    )!;
    const detachedLbl = h.elements.find(
      (el) => el.id === framedLockedLabel.id,
    ) as ExcalidrawTextElement;
    expect(detachedCtr.isDeleted).toBe(false);
    expect(detachedCtr.frameId).toBeNull();
    expect(detachedCtr.boundElements).toEqual([
      { id: framedLockedLabel.id, type: "text" },
    ]);
    expect(detachedLbl.isDeleted).toBe(false);
    expect(detachedLbl.frameId).toBeNull();
    expect(detachedLbl.containerId).toBe(framedCtrWithLockedText.id);
  });

  it("blocks eraser deletion and clears pending erasure when viewModeEnabled is true (including mid-drag toggle)", () => {
    const { h } = window;
    const rect = API.createElement({
      type: "rectangle",
      id: "vm-eraser-rect",
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      backgroundColor: "red",
      fillStyle: "solid",
    });

    API.updateScene({
      elements: [rect],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    const versionBefore = h.elements.find((el) => el.id === rect.id)!.version;
    const undoLenBefore = API.getUndoStack().length;

    const staticRenderSpy = vi.spyOn(StaticScene, "renderStaticScene");
    try {
      UI.clickTool("eraser");
      staticRenderSpy.mockClear();

      // Start dragging across rect, then flip viewModeEnabled mid-drag
      mouse.downAt(80, 150);
      mouse.moveTo(150, 150);

      const midDragCall = staticRenderSpy.mock.calls.at(-1)?.[0];
      expect(
        midDragCall?.renderConfig.elementsPendingErasure.has(rect.id),
      ).toBe(true);

      API.setAppState({ viewModeEnabled: true });

      const afterViewModeCall = staticRenderSpy.mock.calls.at(-1)?.[0];
      expect(afterViewModeCall?.renderConfig.elementsPendingErasure.size).toBe(
        0,
      );

      // Moving further and releasing pointer in viewMode must not erase
      mouse.moveTo(180, 150);
      mouse.upAt(180, 150);

      // Direct click-erase while viewModeEnabled + eraser active tool must not erase
      API.setAppState({
        viewModeEnabled: true,
        activeTool: {
          ...h.state.activeTool,
          type: "eraser",
          customType: null,
        },
      });
      mouse.clickAt(150, 150);

      const rectAfter = h.elements.find((el) => el.id === rect.id)!;
      expect(rectAfter.isDeleted).toBe(false);
      expect(rectAfter.version).toBe(versionBefore);
      expect(API.getUndoStack().length).toBe(undoLenBefore);
    } finally {
      staticRenderSpy.mockRestore();
    }
  });
});
