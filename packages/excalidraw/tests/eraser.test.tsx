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

    // Drag across unlockedTextInLocked -> lockedContainer must survive with clean boundElements
    mouse.downAt(120, 275);
    mouse.moveTo(120, 325);
    mouse.upAt(120, 325);

    const lockedContainerAfter = h.elements.find(
      (el) => el.id === lockedContainer.id,
    )!;
    expect(lockedContainerAfter.isDeleted).toBe(false);
    expect(
      lockedContainerAfter.boundElements?.some(
        (b) => b.id === unlockedTextInLocked.id,
      ) ?? false,
    ).toBe(false);
    expect(
      h.elements.find((el) => el.id === unlockedTextInLocked.id)?.isDeleted,
    ).toBe(true);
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
});
