import React from "react";

import { CaptureUpdateAction } from "@excalidraw/element";

import { Excalidraw } from "../index";
import { API } from "../tests/helpers/api";
import { act, assertElements, render } from "../tests/test-utils";

import { actionCut } from "./actionClipboard";
import { actionDeleteSelected } from "./actionDeleteSelected";
import { createUndoAction } from "./actionHistory";

const { h } = window;

describe("deleting selected elements when frame selected should keep children + select them", () => {
  beforeEach(async () => {
    await render(<Excalidraw />);
  });

  it("frame only", async () => {
    const f1 = API.createElement({
      type: "frame",
    });

    const r1 = API.createElement({
      type: "rectangle",
      frameId: f1.id,
    });

    API.setElements([f1, r1]);

    API.setSelectedElements([f1]);

    act(() => {
      h.app.actionManager.executeAction(actionDeleteSelected);
    });

    assertElements(h.elements, [
      { id: f1.id, isDeleted: true },
      { id: r1.id, isDeleted: false, selected: true },
    ]);
  });

  it("frame + text container (text's frameId set)", async () => {
    const f1 = API.createElement({
      type: "frame",
    });

    const r1 = API.createElement({
      type: "rectangle",
      frameId: f1.id,
    });

    const t1 = API.createElement({
      type: "text",
      width: 200,
      height: 100,
      fontSize: 20,
      containerId: r1.id,
      frameId: f1.id,
    });

    h.app.scene.mutateElement(r1, {
      boundElements: [{ type: "text", id: t1.id }],
    });

    API.setElements([f1, r1, t1]);

    API.setSelectedElements([f1]);

    act(() => {
      h.app.actionManager.executeAction(actionDeleteSelected);
    });

    assertElements(h.elements, [
      { id: f1.id, isDeleted: true },
      { id: r1.id, isDeleted: false, selected: true },
      { id: t1.id, isDeleted: false },
    ]);
  });

  it("frame + text container (text's frameId not set)", async () => {
    const f1 = API.createElement({
      type: "frame",
    });

    const r1 = API.createElement({
      type: "rectangle",
      frameId: f1.id,
    });

    const t1 = API.createElement({
      type: "text",
      width: 200,
      height: 100,
      fontSize: 20,
      containerId: r1.id,
      frameId: null,
    });

    h.app.scene.mutateElement(r1, {
      boundElements: [{ type: "text", id: t1.id }],
    });

    API.setElements([f1, r1, t1]);

    API.setSelectedElements([f1]);

    act(() => {
      h.app.actionManager.executeAction(actionDeleteSelected);
    });

    assertElements(h.elements, [
      { id: f1.id, isDeleted: true },
      { id: r1.id, isDeleted: false, selected: true },
      { id: t1.id, isDeleted: false },
    ]);
  });

  it("frame + text container (text selected too)", async () => {
    const f1 = API.createElement({
      type: "frame",
    });

    const r1 = API.createElement({
      type: "rectangle",
      frameId: f1.id,
    });

    const t1 = API.createElement({
      type: "text",
      width: 200,
      height: 100,
      fontSize: 20,
      containerId: r1.id,
      frameId: null,
    });

    h.app.scene.mutateElement(r1, {
      boundElements: [{ type: "text", id: t1.id }],
    });

    API.setElements([f1, r1, t1]);

    API.setSelectedElements([f1, t1]);

    act(() => {
      h.app.actionManager.executeAction(actionDeleteSelected);
    });

    assertElements(h.elements, [
      { id: f1.id, isDeleted: true },
      { id: r1.id, isDeleted: false, selected: true },
      { id: t1.id, isDeleted: false },
    ]);
  });

  it("frame + labeled arrow", async () => {
    const f1 = API.createElement({
      type: "frame",
    });

    const a1 = API.createElement({
      type: "arrow",
      frameId: f1.id,
    });

    const t1 = API.createElement({
      type: "text",
      width: 200,
      height: 100,
      fontSize: 20,
      containerId: a1.id,
      frameId: null,
    });

    h.app.scene.mutateElement(a1, {
      boundElements: [{ type: "text", id: t1.id }],
    });

    API.setElements([f1, a1, t1]);

    API.setSelectedElements([f1, t1]);

    act(() => {
      h.app.actionManager.executeAction(actionDeleteSelected);
    });

    assertElements(h.elements, [
      { id: f1.id, isDeleted: true },
      { id: a1.id, isDeleted: false, selected: true },
      { id: t1.id, isDeleted: false },
    ]);
  });

  it("frame + children selected", async () => {
    const f1 = API.createElement({
      type: "frame",
    });
    const r1 = API.createElement({
      type: "rectangle",
      frameId: f1.id,
    });
    API.setElements([f1, r1]);

    API.setSelectedElements([f1, r1]);

    act(() => {
      h.app.actionManager.executeAction(actionDeleteSelected);
    });

    assertElements(h.elements, [
      { id: f1.id, isDeleted: true },
      { id: r1.id, isDeleted: false, selected: true },
    ]);
  });

  it("clears frameId and avoids selecting bound text when frame, container, and bound text are co-selected (#71)", async () => {
    const f1 = API.createElement({
      type: "frame",
      id: "f1-71",
    });
    const r1 = API.createElement({
      type: "rectangle",
      id: "r1-71",
      frameId: f1.id,
    });
    const t1 = API.createElement({
      type: "text",
      id: "t1-71",
      width: 120,
      height: 30,
      fontSize: 20,
      containerId: r1.id,
      frameId: f1.id,
    });
    const r1WithText = {
      ...r1,
      boundElements: [{ type: "text" as const, id: t1.id }],
    };

    API.updateScene({
      elements: [r1WithText, t1, f1],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    API.setSelectedElements([f1, r1WithText, t1]);

    act(() => {
      h.app.actionManager.executeAction(actionDeleteSelected);
    });

    assertElements(h.elements, [
      { id: r1.id, isDeleted: false, frameId: null, selected: true },
      { id: t1.id, isDeleted: false, frameId: null },
      { id: f1.id, isDeleted: true },
    ]);
    expect(h.state.selectedElementIds[t1.id]).toBeUndefined();

    // Undo cleanly restores frame and original frameId on surviving children
    act(() => {
      h.app.actionManager.executeAction(createUndoAction(h.history));
    });

    const f1AfterUndo = h.elements.find((el) => el.id === f1.id)!;
    const r1AfterUndo = h.elements.find((el) => el.id === r1.id)!;
    const t1AfterUndo = h.elements.find((el) => el.id === t1.id)!;
    expect(f1AfterUndo.isDeleted).toBe(false);
    expect(r1AfterUndo.frameId).toBe(f1.id);
    expect(t1AfterUndo.frameId).toBe(f1.id);
  });

  it("preserves unselected bound label with frameId: null when frame and its labeled arrow are co-selected (#71)", async () => {
    const f1 = API.createElement({
      type: "frame",
      id: "f1-arrow-71",
    });
    const a1 = API.createElement({
      type: "arrow",
      id: "a1-arrow-71",
      frameId: f1.id,
    });
    const t1 = API.createElement({
      type: "text",
      id: "t1-arrow-71",
      width: 120,
      height: 30,
      fontSize: 20,
      containerId: a1.id,
      frameId: null,
    });
    const a1WithText = {
      ...a1,
      boundElements: [{ type: "text" as const, id: t1.id }],
    };

    API.setElements([a1WithText, t1, f1]);
    API.setSelectedElements([f1, a1WithText]);

    act(() => {
      h.app.actionManager.executeAction(actionDeleteSelected);
    });

    assertElements(h.elements, [
      { id: a1.id, isDeleted: false, frameId: null, selected: true },
      { id: t1.id, isDeleted: false, frameId: null },
      { id: f1.id, isDeleted: true },
    ]);
    const liveA1 = h.elements.find((el) => el.id === a1.id)!;
    const liveT1 = h.elements.find((el) => el.id === t1.id)!;
    expect(liveA1.boundElements).toEqual([{ type: "text", id: t1.id }]);
    expect("containerId" in liveT1 && liveT1.containerId).toBe(a1.id);
  });

  it("does not select or mutate already-deleted tombstones inside a deleted frame (#71)", async () => {
    const f1 = API.createElement({
      type: "frame",
      id: "f1-tombstone-71",
    });
    const r1 = API.createElement({
      type: "rectangle",
      id: "r1-live-71",
      frameId: f1.id,
    });
    const delR = API.createElement({
      type: "rectangle",
      id: "r2-deleted-71",
      frameId: f1.id,
      isDeleted: true,
    });
    API.setElements([r1, delR, f1]);
    API.setSelectedElements([f1]);
    const tombstoneBeforeDelete = h.elements.find((el) => el.id === delR.id)!;
    const delVersionBeforeDelete = tombstoneBeforeDelete.version;

    act(() => {
      h.app.actionManager.executeAction(actionDeleteSelected);
    });

    assertElements(h.elements, [
      { id: r1.id, isDeleted: false, frameId: null, selected: true },
      { id: delR.id, isDeleted: true, frameId: f1.id },
      { id: f1.id, isDeleted: true },
    ]);
    const tombstone = h.elements.find((el) => el.id === delR.id)!;
    expect(tombstone).toBe(tombstoneBeforeDelete);
    expect(tombstone.version).toBe(delVersionBeforeDelete);
    expect(h.state.selectedElementIds[delR.id]).toBeUndefined();
  });
});

describe("cutting a selected frame takes its children along", () => {
  beforeEach(async () => {
    await render(<Excalidraw />);
  });

  const createFrameWithChildren = () => {
    const f1 = API.createElement({ type: "frame" });
    const r1 = API.createElement({ type: "rectangle", frameId: f1.id });
    const r2 = API.createElement({ type: "rectangle", frameId: f1.id });
    const t1 = API.createElement({
      type: "text",
      containerId: r2.id,
      frameId: f1.id,
    });
    h.app.scene.mutateElement(r2, {
      boundElements: [{ type: "text", id: t1.id }],
    });
    API.setElements([f1, r1, r2, t1]);
    return { f1, r1, r2, t1 };
  };

  /** as on ctrl+x, with the clipboard data of the cut event */
  const cut = () => {
    const data = new Map<string, string>();
    const event = {
      clipboardData: {
        setData: (type: string, value: string) => data.set(type, value),
        getData: (type: string) => data.get(type),
      },
    } as unknown as ClipboardEvent;
    act(() => {
      h.app.actionManager.executeAction(actionCut, "keyboard", event);
    });
  };

  it("frame only", async () => {
    const { f1, r1, r2, t1 } = createFrameWithChildren();
    API.setSelectedElements([f1]);

    cut();

    assertElements(h.elements, [
      { id: f1.id, isDeleted: true },
      { id: r1.id, isDeleted: true },
      { id: r2.id, isDeleted: true },
      { id: t1.id, isDeleted: true },
    ]);
  });

  it("frame + children selected", async () => {
    const { f1, r1, r2, t1 } = createFrameWithChildren();
    API.setSelectedElements([f1, r1, r2]);

    cut();

    assertElements(h.elements, [
      { id: f1.id, isDeleted: true },
      { id: r1.id, isDeleted: true },
      { id: r2.id, isDeleted: true },
      { id: t1.id, isDeleted: true },
    ]);
  });

  it("frame with labeled arrow whose label has frameId: null deletes the label too and restores on undo (#71)", async () => {
    const f1 = API.createElement({
      type: "frame",
      id: "f1-cut-arrow-71",
    });
    const a1 = API.createElement({
      type: "arrow",
      id: "a1-cut-arrow-71",
      frameId: f1.id,
    });
    const t1 = API.createElement({
      type: "text",
      id: "t1-cut-arrow-71",
      width: 120,
      height: 30,
      fontSize: 20,
      containerId: a1.id,
      frameId: null,
    });
    const a1WithText = {
      ...a1,
      boundElements: [{ type: "text" as const, id: t1.id }],
    };

    API.updateScene({
      elements: [a1WithText, t1, f1],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    API.setSelectedElements([f1]);

    cut();

    assertElements(h.elements, [
      { id: a1.id, isDeleted: true },
      { id: t1.id, isDeleted: true },
      { id: f1.id, isDeleted: true },
    ]);

    act(() => {
      h.app.actionManager.executeAction(createUndoAction(h.history));
    });

    const liveF1 = h.elements.find((el) => el.id === f1.id)!;
    const liveA1 = h.elements.find((el) => el.id === a1.id)!;
    const liveT1 = h.elements.find((el) => el.id === t1.id)!;
    expect(liveF1.isDeleted).toBe(false);
    expect(liveA1.isDeleted).toBe(false);
    expect(liveT1.isDeleted).toBe(false);
    expect("containerId" in liveT1 && liveT1.containerId).toBe(a1.id);
  });
});
