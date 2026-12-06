import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { reseed } from "@excalidraw/common";
import {
  bindBindingElementToFixedPoint,
  CaptureUpdateAction,
  LazyOriginalElementsMap,
  mutateElement,
  registerPreMutationHook,
  updateBoundArrow,
} from "@excalidraw/element";
import * as duplicateModule from "@excalidraw/element/duplicate";
import { pointFrom } from "@excalidraw/math";

import type {
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  NonDeleted,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";
import type { LocalPoint } from "@excalidraw/math";

import { Excalidraw } from "../../index";
import { API } from "../helpers/api";
import { Keyboard, Pointer } from "../helpers/ui";
import { act, fireEvent, render, unmountComponent } from "../test-utils";

import type { PointerDownState } from "../../types";

unmountComponent();

const { h } = window;
const mouse = new Pointer("mouse");

const buildLargeFrameScene = () => {
  const frame = API.createElement({
    type: "frame",
    id: "cow-frame",
    x: 0,
    y: 0,
    width: 400,
    height: 300,
  });

  const children: NonDeletedExcalidrawElement[] = [];
  for (let i = 0; i < 20; i++) {
    const col = i % 5;
    const row = Math.floor(i / 5);
    children.push(
      API.createElement({
        type: "rectangle",
        id: `cow-child-${i}`,
        x: 20 + col * 70,
        y: 20 + row * 60,
        width: 50,
        height: 40,
        frameId: frame.id,
      }),
    );
  }

  const labeledContainer = API.createElement({
    type: "rectangle",
    id: "cow-labeled-box",
    x: 20,
    y: 245,
    width: 100,
    height: 40,
    frameId: frame.id,
    boundElements: [{ id: "cow-labeled-text", type: "text" }],
  });
  const boundText = API.createElement({
    type: "text",
    id: "cow-labeled-text",
    x: 35,
    y: 255,
    width: 70,
    height: 20,
    text: "FrameLbl",
    containerId: labeledContainer.id,
    frameId: frame.id,
  });

  const externalTarget = API.createElement({
    type: "rectangle",
    id: "cow-ext-target",
    x: 520,
    y: 40,
    width: 80,
    height: 60,
  });
  const boundArrow = API.createElement({
    type: "arrow",
    id: "cow-bound-arrow",
    x: 70,
    y: 40,
    width: 450,
    height: 30,
    points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(450, 30)],
  }) as NonDeleted<ExcalidrawArrowElement>;

  // Add 180 unrelated shapes far off to the right (200+ total elements)
  const unrelated: NonDeletedExcalidrawElement[] = [];
  for (let i = 0; i < 180; i++) {
    unrelated.push(
      API.createElement({
        type: "rectangle",
        id: `cow-unrelated-${i}`,
        x: 1000 + (i % 15) * 80,
        y: Math.floor(i / 15) * 80,
        width: 50,
        height: 40,
      }),
    );
  }

  const allElements: NonDeletedExcalidrawElement[] = [
    ...children,
    labeledContainer,
    boundText,
    frame,
    externalTarget,
    boundArrow,
    ...unrelated,
  ];
  API.setElements(allElements);

  act(() => {
    const liveChild0 = h.scene.getNonDeletedElement(
      children[0].id,
    ) as NonDeleted<ExcalidrawBindableElement>;
    const liveExt = h.scene.getNonDeletedElement(
      externalTarget.id,
    ) as NonDeleted<ExcalidrawBindableElement>;
    const liveArrow = h.scene.getNonDeletedElement(
      boundArrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;

    bindBindingElementToFixedPoint(
      liveArrow,
      liveChild0,
      "start",
      [0.5, 0.5],
      h.scene,
    );
    bindBindingElementToFixedPoint(
      liveArrow,
      liveExt,
      "end",
      [0.5, 0.5],
      h.scene,
    );
    updateBoundArrow(liveArrow, h.scene, h.scene.getNonDeletedElementsMap());
    // Seed store baseline snapshot so Undo/Redo and pointerup macro capture
    // only diff subsequent drag mutations rather than the initial 205-element setup.
    h.store.scheduleCapture();
    h.store.commit(h.scene.getElementsMapIncludingDeleted(), h.state);
  });

  return {
    frameId: frame.id,
    childIds: children.map((el) => el.id),
    labeledContainerId: labeledContainer.id,
    boundTextId: boundText.id,
    arrowId: boundArrow.id,
    externalTargetId: externalTarget.id,
    unrelatedIds: unrelated.map((el) => el.id),
    totalCount: allElements.length,
  };
};

describe("PointerDownState lazy Copy-on-Write originalElements (#137a)", () => {
  beforeEach(() => {
    localStorage.clear();
    reseed(7);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("performs zero deepCopyElement calls on plain pointerdown in a 200+ element scene and disposes pre-mutation hook on pointerup", async () => {
    let capturedState: PointerDownState | null = null;
    await render(
      <Excalidraw
        onPointerDown={(_tool, pointerDownState) => {
          capturedState = pointerDownState;
        }}
      />,
    );

    const scene = buildLargeFrameScene();
    const copySpy = vi.spyOn(duplicateModule, "deepCopyElement");

    // Plain pointerdown on empty canvas area (no element hit, no mutation)
    mouse.downAt(700, 500);

    expect(capturedState).not.toBeNull();
    expect(capturedState!.originalElements.size).toBe(scene.totalCount);
    expect(copySpy).toHaveBeenCalledTimes(0);

    // Release pointer -> hook must be disposed
    mouse.upAt(700, 500);
    copySpy.mockClear();

    // Mutating an element after pointerup must trigger ZERO snapshot copies
    act(() => {
      const target = h.scene.getNonDeletedElement(scene.unrelatedIds[0])!;
      h.scene.mutateElement(target, { x: target.x + 25 });
    });
    expect(copySpy).toHaveBeenCalledTimes(0);
  });

  it("snapshots only mutated elements during a 20-child Frame drag with exact pre-drag geometry while leaving unrelated shapes uncopied", async () => {
    let capturedState: PointerDownState | null = null;
    await render(
      <Excalidraw
        onPointerDown={(_tool, pointerDownState) => {
          capturedState = pointerDownState;
        }}
      />,
    );

    const scene = buildLargeFrameScene();
    const liveFrame = h.scene.getNonDeletedElement(scene.frameId)!;
    const liveChild0 = h.scene.getNonDeletedElement(scene.childIds[0])!;
    const liveArrow = h.scene.getNonDeletedElement(
      scene.arrowId,
    ) as NonDeleted<ExcalidrawArrowElement>;

    const origFramePos = { x: liveFrame.x, y: liveFrame.y };
    const origChild0Pos = { x: liveChild0.x, y: liveChild0.y };
    const origArrowPos = {
      x: liveArrow.x,
      y: liveArrow.y,
      points: liveArrow.points.map((pt) => [pt[0], pt[1]]),
    };

    API.setSelectedElements([liveFrame]);

    const copySpy = vi.spyOn(duplicateModule, "deepCopyElement");

    // PointerDown on frame border — must copy 0 elements eagerly
    mouse.downAt(0, 150);
    expect(copySpy).toHaveBeenCalledTimes(0);

    // Drag frame by (+60, +40)
    mouse.moveTo(60, 190);
    // Mid-drag: ONLY moved frame/children/bound arrows should be copied
    const midDragCopiedIds = new Set(
      copySpy.mock.calls.map((call) => call[0].id),
    );
    expect(midDragCopiedIds.size).toBeGreaterThan(0);
    expect(midDragCopiedIds.size).toBeLessThan(60);
    expect(midDragCopiedIds.has(scene.unrelatedIds[0])).toBe(false);
    expect(midDragCopiedIds.has(scene.unrelatedIds[179])).toBe(false);

    mouse.upAt(60, 190);

    // Significantly fewer copies than the 200+ scene elements (unrelated 180 shapes untouched!)
    const copiedIds = new Set(copySpy.mock.calls.map((call) => call[0].id));
    expect(copiedIds.size).toBeGreaterThan(0);
    expect(copiedIds.size).toBeLessThan(60);
    expect(copiedIds.has(scene.unrelatedIds[0])).toBe(false);
    expect(copiedIds.has(scene.unrelatedIds[179])).toBe(false);

    // Live elements moved
    expect(h.scene.getNonDeletedElement(scene.frameId)!.x).toBe(
      origFramePos.x + 60,
    );
    expect(h.scene.getNonDeletedElement(scene.frameId)!.y).toBe(
      origFramePos.y + 40,
    );
    expect(h.scene.getNonDeletedElement(scene.childIds[0])!.x).toBe(
      origChild0Pos.x + 60,
    );

    // Snapshots in originalElements retain exact pre-drag geometry & are distinct copies
    const origFrame = capturedState!.originalElements.get(scene.frameId)!;
    const origChild0 = capturedState!.originalElements.get(scene.childIds[0])!;
    const origArrow = capturedState!.originalElements.get(
      scene.arrowId,
    ) as NonDeleted<ExcalidrawArrowElement>;

    expect(origFrame).not.toBe(h.scene.getNonDeletedElement(scene.frameId));
    expect({ x: origFrame.x, y: origFrame.y }).toEqual(origFramePos);
    expect({ x: origChild0.x, y: origChild0.y }).toEqual(origChild0Pos);
    expect(origArrow.x).toBe(origArrowPos.x);
    expect(origArrow.y).toBe(origArrowPos.y);
    expect(origArrow.points.map((pt) => [pt[0], pt[1]])).toEqual(
      origArrowPos.points,
    );
  });

  it("supports Alt+drag duplication with originalElements.set and clean Undo/Redo", async () => {
    let capturedState: PointerDownState | null = null;
    await render(
      <Excalidraw
        autoFocus={true}
        handleKeyboardGlobally={true}
        onPointerDown={(_tool, pointerDownState) => {
          capturedState = pointerDownState;
        }}
      />,
    );

    const rect = API.createElement({
      type: "rectangle",
      id: "cow-alt-rect",
      x: 50,
      y: 50,
      width: 80,
      height: 60,
    });
    act(() => {
      h.app.updateScene({
        elements: [rect],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
    });
    API.setSelectedElements([h.scene.getNonDeletedElement(rect.id)!]);

    const origCount = h.scene.getNonDeletedElements().length;
    expect(origCount).toBe(1);

    // Alt+drag duplicate (hold Alt via Keyboard helper, hit border/bbox & drag past threshold)
    Keyboard.withModifierKeys({ alt: true }, () => {
      mouse.downAt(50, 80);
      mouse.moveTo(170, 140);
      mouse.upAt(170, 140);
    });

    const afterDup = h.scene.getNonDeletedElements();
    expect(afterDup).toHaveLength(2);
    expect(capturedState!.originalElements.size).toBe(2);

    const origRectAfter = h.scene.getNonDeletedElement(rect.id)!;
    expect(origRectAfter.x).toBe(50);
    expect(origRectAfter.y).toBe(50);

    // Undo restores single original rectangle; Redo restores duplicate
    Keyboard.undo();
    expect(h.scene.getNonDeletedElements()).toHaveLength(1);
    Keyboard.redo();
    expect(h.scene.getNonDeletedElements()).toHaveLength(2);
  });

  it("disposes pre-mutation hook cleanly on pointercancel, viewModeEnabled pointerdown, and unmount mid-drag", async () => {
    const { container, unmount } = await render(<Excalidraw />);
    const canvas = container.querySelector("canvas.interactive")!;
    const rect = API.createElement({
      type: "rectangle",
      id: "cow-cleanup-rect",
      x: 40,
      y: 40,
      width: 100,
      height: 80,
    });
    const probeRect = API.createElement({
      type: "rectangle",
      id: "cow-cleanup-probe",
      x: 300,
      y: 300,
      width: 60,
      height: 60,
    });
    API.setElements([rect, probeRect]);

    const copySpy = vi.spyOn(duplicateModule, "deepCopyElement");

    // 1. pointercancel mid-interaction disposes hook (prove hook was active first!)
    fireEvent.pointerDown(canvas, { clientX: 90, clientY: 80, pointerId: 1 });
    expect(copySpy).toHaveBeenCalledTimes(0);
    act(() => {
      const liveProbe = h.scene.getNonDeletedElement(probeRect.id)!;
      h.scene.mutateElement(liveProbe, { x: liveProbe.x + 5 });
    });
    expect(copySpy).toHaveBeenCalledTimes(1);
    fireEvent.pointerCancel(canvas, { clientX: 90, clientY: 80, pointerId: 1 });
    copySpy.mockClear();
    act(() => {
      const live = h.scene.getNonDeletedElement(rect.id)!;
      h.scene.mutateElement(live, { x: live.x + 10 });
    });
    expect(copySpy).toHaveBeenCalledTimes(0);

    // 2. viewModeEnabled pointerdown disposes hook immediately (no listeners attached)
    API.setAppState({ viewModeEnabled: true });
    fireEvent.pointerDown(canvas, { clientX: 90, clientY: 80, pointerId: 2 });
    copySpy.mockClear();
    act(() => {
      const live = h.scene.getNonDeletedElement(rect.id)!;
      h.scene.mutateElement(live, { x: live.x + 10 });
    });
    expect(copySpy).toHaveBeenCalledTimes(0);
    fireEvent.pointerUp(canvas, { clientX: 90, clientY: 80, pointerId: 2 });

    // 3. unmount mid-drag disposes hook cleanly without leaking into module-level Set
    API.setAppState({ viewModeEnabled: false });
    const liveBeforeUnmount = h.scene.getNonDeletedElement(rect.id)!;
    const probeBeforeUnmount = h.scene.getNonDeletedElement(probeRect.id)!;
    fireEvent.pointerDown(canvas, {
      clientX: liveBeforeUnmount.x + 20,
      clientY: liveBeforeUnmount.y + 20,
      pointerId: 3,
    });
    act(() => {
      h.scene.mutateElement(probeBeforeUnmount, {
        x: probeBeforeUnmount.x + 5,
      });
    });
    expect(copySpy).toHaveBeenCalledTimes(1);
    const savedScene = h.scene;
    unmount();
    copySpy.mockClear();
    savedScene.mutateElement(liveBeforeUnmount, {
      x: liveBeforeUnmount.x + 15,
    });
    expect(copySpy).toHaveBeenCalledTimes(0);
  });

  it("LazyOriginalElementsMap preserves exact ES Map semantics, delete+re-set order, lazy ref stability, and pre-mutation hook invariants", () => {
    const elA = API.createElement({ type: "rectangle", id: "a", x: 10, y: 20 });
    const elB = API.createElement({ type: "rectangle", id: "b", x: 30, y: 40 });
    const elC = API.createElement({ type: "rectangle", id: "c", x: 50, y: 60 });
    const elD = API.createElement({ type: "rectangle", id: "d", x: 70, y: 80 });
    const elBReplacement = API.createElement({
      type: "rectangle",
      id: "b",
      x: 300,
      y: 400,
    });
    const elAReadded = API.createElement({
      type: "rectangle",
      id: "a",
      x: 111,
      y: 222,
    });

    const baseMap = new Map<string, NonDeletedExcalidrawElement>([
      [elA.id, elA],
      [elB.id, elB],
      [elC.id, elC],
    ]);
    const oracle = new Map<string, NonDeletedExcalidrawElement>([
      [elA.id, duplicateModule.deepCopyElement(elA)],
      [elB.id, duplicateModule.deepCopyElement(elB)],
      [elC.id, duplicateModule.deepCopyElement(elC)],
    ]);

    const copySpy = vi.spyOn(duplicateModule, "deepCopyElement");
    const lazy = new LazyOriginalElementsMap(baseMap);
    expect(lazy).toBeInstanceOf(Map);
    expect(lazy.size).toBe(3);
    expect(lazy.has("a")).toBe(true);
    expect(lazy.has("missing")).toBe(false);
    expect(Array.from(lazy.keys())).toEqual(["a", "b", "c"]);
    // Constructing, size, has, and keys() must perform ZERO deep copies
    expect(copySpy).toHaveBeenCalledTimes(0);

    // Pre-mutation hook: no-op mutateElement performs 0 copies
    const dispose = registerPreMutationHook((el) =>
      lazy.snapshotBeforeMutation(el),
    );
    try {
      mutateElement(elB, baseMap, { x: elB.x });
      expect(copySpy).toHaveBeenCalledTimes(0);

      // Replaced object with same id (base !== el) performs 0 copies
      lazy.snapshotBeforeMutation(elBReplacement);
      expect(copySpy).toHaveBeenCalledTimes(0);

      // Real mutation snapshots BEFORE first property write, once only
      mutateElement(elB, baseMap, { x: 999, y: 888 });
      expect(copySpy).toHaveBeenCalledTimes(1);
      mutateElement(elB, baseMap, { x: 1234 });
      expect(copySpy).toHaveBeenCalledTimes(1);
    } finally {
      dispose();
    }

    const snapB1 = lazy.get("b");
    const snapB2 = lazy.get("b");
    expect(snapB1).toBe(snapB2);
    expect(snapB1).not.toBe(elB);
    expect(snapB1?.x).toBe(30);
    expect(snapB1?.y).toBe(40);
    expect(copySpy).toHaveBeenCalledTimes(1);

    // Lazy get() on untouched element materializes once and stays ref-stable
    const snapC1 = lazy.get("c");
    const snapC2 = lazy.get("c");
    expect(snapC1).toBe(snapC2);
    expect(snapC1).not.toBe(elC);
    expect(copySpy).toHaveBeenCalledTimes(2);

    // Delete + re-set base key moves it to the END, matching native Map insertion order
    expect(lazy.delete("a")).toBe(true);
    expect(lazy.delete("a")).toBe(false);
    expect(oracle.delete("a")).toBe(true);
    expect(lazy.size).toBe(oracle.size);
    expect(lazy.has("a")).toBe(false);
    expect(lazy.get("a")).toBeUndefined();

    lazy.set("a", elAReadded);
    oracle.set("a", elAReadded);
    lazy.set("d", elD);
    oracle.set("d", elD);
    // Overriding existing non-deleted base key keeps its original slot
    lazy.set("b", elBReplacement);
    oracle.set("b", elBReplacement);

    expect(lazy.size).toBe(oracle.size);
    expect(Array.from(lazy.keys())).toEqual(Array.from(oracle.keys()));
    expect(Array.from(lazy.values()).map((e) => [e.id, e.x])).toEqual(
      Array.from(oracle.values()).map((e) => [e.id, e.x]),
    );
    expect(Array.from(lazy).map(([k, e]) => [k, e.x])).toEqual(
      Array.from(oracle).map(([k, e]) => [k, e.x]),
    );

    // forEach passes (value, key, this) and respects thisArg
    const receiver = { tag: "ctx" };
    const visited: string[] = [];
    lazy.forEach(function (this: typeof receiver, val, key, map) {
      expect(this).toBe(receiver);
      expect(map).toBe(lazy);
      visited.push(`${key}:${val.x}`);
    }, receiver);
    expect(visited).toEqual(["b:300", "c:50", "a:111", "d:70"]);

    // Delete overridden base key & re-added deleted base key
    expect(lazy.delete("b")).toBe(true);
    expect(lazy.delete("a")).toBe(true);
    expect(lazy.delete("missing")).toBe(false);
    expect(lazy.size).toBe(2);
    expect(Array.from(lazy.keys())).toEqual(["c", "d"]);

    // Mid-iteration clear() terminates cleanly without throwing
    const seenBeforeClear: string[] = [];
    for (const [k] of lazy.entries()) {
      seenBeforeClear.push(k);
      lazy.clear();
    }
    expect(seenBeforeClear).toEqual(["c"]);
    expect(lazy.size).toBe(0);
    expect(Array.from(lazy.keys())).toEqual([]);
    expect(lazy.has("d")).toBe(false);
  });
});
