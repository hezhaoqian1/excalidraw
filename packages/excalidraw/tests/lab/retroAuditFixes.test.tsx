import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { KEYS, reseed, STATS_PANELS } from "@excalidraw/common";
import { computeBoundTextPosition } from "@excalidraw/element";
import * as elementModule from "@excalidraw/element";

import type {
  ExcalidrawTextElementWithContainer,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import { getSceneChildrenByFrameId } from "../../components/Stats/utils";
import { Excalidraw } from "../../index";
import { API } from "../helpers/api";
import { Keyboard, Pointer, UI } from "../helpers/ui";
import {
  act,
  fireEvent,
  render,
  unmountComponent,
  waitFor,
} from "../test-utils";

unmountComponent();

const { h } = window;
const mouse = new Pointer("mouse");

const getTextEditor = async () => {
  let editor: HTMLTextAreaElement | null = null;
  await waitFor(() => {
    editor = document.querySelector<HTMLTextAreaElement>(".excalidraw-wysiwyg");
    if (!editor) {
      throw new Error("editor not mounted");
    }
  });
  return editor!;
};

const getStatsInput = (label: string) =>
  UI.queryStatsProperty(label)?.querySelector(
    ".drag-input",
  ) as HTMLInputElement | null;

const getStatsLabel = (label: string) =>
  UI.queryStatsProperty(label)?.querySelector(
    ".drag-input-label",
  ) as HTMLDivElement | null;

describe("Retrospective 4-domain audit repros (#139)", () => {
  beforeEach(() => {
    localStorage.clear();
    reseed(23);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("[P1-2] Sticky-note empty placeholder Escape/blur snapshot sync (#139a)", () => {
    const createNoteByClick = async () => {
      UI.clickTool("stickynote");
      mouse.downAt(300, 300);
      mouse.up();
      const editor = await getTextEditor();
      await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
      return editor;
    };

    const liveTexts = () =>
      h.elements.filter((el) => el.type === "text" && !el.isDeleted);

    const liveNotes = () =>
      h.elements.filter((el) => el.type === "stickynote" && !el.isDeleted);

    it("does not resurrect a deleted empty ghost label when undoing a subsequent unrelated shape", async () => {
      await render(
        <Excalidraw autoFocus={true} handleKeyboardGlobally={true} />,
      );
      const editor = await createNoteByClick();

      Keyboard.keyPress(KEYS.ESCAPE, editor);
      expect(h.state.editingTextElement).toBeNull();
      expect(liveNotes()).toHaveLength(1);
      expect(liveTexts()).toHaveLength(0);
      expect(liveNotes()[0].boundElements ?? []).toHaveLength(0);

      // Draw an unrelated rectangle and undo it
      UI.clickTool("rectangle");
      mouse.downAt(50, 50);
      mouse.moveTo(150, 120);
      mouse.upAt(150, 120);
      expect(
        h.elements.filter((el) => el.type === "rectangle" && !el.isDeleted),
      ).toHaveLength(1);

      Keyboard.undo();

      expect(
        h.elements.filter((el) => el.type === "rectangle" && !el.isDeleted),
      ).toHaveLength(0);
      expect(liveNotes()).toHaveLength(1);
      // Ghost empty label must NOT be resurrected or re-attached to the sticky note!
      expect(liveTexts()).toHaveLength(0);
      expect(liveNotes()[0].boundElements ?? []).toHaveLength(0);
    });

    it("does not resurrect a deleted empty ghost label across Undo -> Redo", async () => {
      await render(
        <Excalidraw autoFocus={true} handleKeyboardGlobally={true} />,
      );
      const editor = await createNoteByClick();

      Keyboard.keyPress(KEYS.ESCAPE, editor);
      expect(liveNotes()).toHaveLength(1);
      expect(liveTexts()).toHaveLength(0);

      Keyboard.undo();
      expect(liveNotes()).toHaveLength(0);
      expect(liveTexts()).toHaveLength(0);

      Keyboard.redo();
      expect(liveNotes()).toHaveLength(1);
      expect(liveTexts()).toHaveLength(0);
      expect(liveNotes()[0].boundElements ?? []).toHaveLength(0);
    });

    it("advances store.snapshot on empty blur so clicking empty canvas does not emit a dirty element undo entry", async () => {
      await render(
        <Excalidraw autoFocus={true} handleKeyboardGlobally={true} />,
      );
      const editor = await createNoteByClick();
      const placeholderText = h.elements.find((el) => el.type === "text")!;

      act(() => editor.blur());
      expect(h.state.editingTextElement).toBeNull();
      // store.snapshot must already reflect placeholder deletion cleanly
      const snapText = h.store.snapshot.elements.get(placeholderText.id);
      expect(snapText?.isDeleted).toBe(true);
    });
  });

  describe("[P1-1] MultiPosition & MultiDimension live updates on in-place Scene.mutateElement (#139b)", () => {
    it("updates Stats X/Y/W/H on in-place mutateElement + triggerUpdate and during X label scrub without replacing appState", async () => {
      await render(<Excalidraw />);
      const r1 = API.createElement({
        type: "rectangle",
        id: "mp-r1",
        x: 100,
        y: 100,
        width: 100,
        height: 80,
      });
      const r2 = API.createElement({
        type: "rectangle",
        id: "mp-r2",
        x: 100,
        y: 220,
        width: 100,
        height: 80,
      });
      API.setElements([r1, r2]);
      API.setAppState({
        stats: {
          open: true,
          panels: STATS_PANELS.elementProperties,
        },
      });
      API.setSelectedElements([
        h.scene.getNonDeletedElement(r1.id)!,
        h.scene.getNonDeletedElement(r2.id)!,
      ]);

      expect(getStatsInput("X")?.value).toBe("100");
      expect(getStatsInput("W")?.value).toBe("100");

      // In-place mutation + triggerUpdate without replacing appState
      act(() => {
        h.scene.mutateElement(
          h.scene.getNonDeletedElement(r1.id)!,
          { x: 160, width: 140 },
          { informMutation: false, isDragging: false },
        );
        h.scene.mutateElement(
          h.scene.getNonDeletedElement(r2.id)!,
          { x: 160, width: 140 },
          { informMutation: false, isDragging: false },
        );
        h.scene.triggerUpdate();
      });

      expect(getStatsInput("X")?.value).toBe("160");
      expect(getStatsInput("W")?.value).toBe("140");

      // Label scrub on MultiPosition X
      const xLabel = getStatsLabel("X")!;
      fireEvent.pointerDown(xLabel, { clientX: 50, clientY: 10, button: 0 });
      fireEvent.pointerMove(window, { clientX: 50, clientY: 10 });
      fireEvent.pointerMove(window, { clientX: 85, clientY: 10 });
      expect(h.scene.getNonDeletedElement(r1.id)!.x).toBe(195);
      expect(getStatsInput("X")?.value).toBe("195");
      fireEvent.pointerUp(window, { clientX: 85, clientY: 10 });
    });
  });

  describe("[P1-3] Stats Angle & MultiAngle orbit off-center bound text (#139b)", () => {
    const createTopAlignedBox = (id: string, x: number, y: number) => {
      const box = API.createElement({
        type: "rectangle",
        id,
        x,
        y,
        width: 200,
        height: 200,
        boundElements: [{ id: `${id}-txt`, type: "text" }],
      });
      const txt = API.createElement({
        type: "text",
        id: `${id}-txt`,
        x: x + 60,
        y: y + 10,
        width: 80,
        height: 25,
        text: "TopLbl",
        verticalAlign: "top",
        containerId: id,
      }) as NonDeletedExcalidrawElement;
      return { box, txt };
    };

    it("single-element Angle commit and scrub reposition off-center bound text via computeBoundTextPosition", async () => {
      await render(<Excalidraw />);
      const { box, txt } = createTopAlignedBox("ang-box", 100, 100);
      API.setElements([box, txt]);
      API.setAppState({
        stats: { open: true, panels: STATS_PANELS.elementProperties },
      });
      API.setSelectedElements([h.scene.getNonDeletedElement(box.id)!]);

      const angleInput = getStatsInput("A")!;
      fireEvent.focus(angleInput);
      fireEvent.change(angleInput, { target: { value: "90" } });
      fireEvent.keyDown(angleInput, { key: KEYS.ENTER });

      const elementsMap = h.scene.getNonDeletedElementsMap();
      const liveBox = h.scene.getNonDeletedElement(box.id)!;
      const liveTxt = h.scene.getNonDeletedElement(
        txt.id,
      ) as ExcalidrawTextElementWithContainer;
      const expectedAfterCommit = computeBoundTextPosition(
        liveBox,
        liveTxt,
        elementsMap,
      );
      expect(liveTxt.x).toBeCloseTo(expectedAfterCommit.x, 4);
      expect(liveTxt.y).toBeCloseTo(expectedAfterCommit.y, 4);

      // Scrub by +45 degrees -> 135 degrees
      const angleLabel = getStatsLabel("A")!;
      fireEvent.pointerDown(angleLabel, {
        clientX: 10,
        clientY: 10,
        button: 0,
      });
      fireEvent.pointerMove(window, { clientX: 10, clientY: 10 });
      fireEvent.pointerMove(window, { clientX: 55, clientY: 10 });
      fireEvent.pointerUp(window, { clientX: 55, clientY: 10 });

      const expectedAfterScrub = computeBoundTextPosition(
        liveBox,
        liveTxt,
        elementsMap,
      );
      expect(liveTxt.x).toBeCloseTo(expectedAfterScrub.x, 4);
      expect(liveTxt.y).toBeCloseTo(expectedAfterScrub.y, 4);
    });

    it("MultiAngle commit repositions off-center bound text for every rotated container", async () => {
      await render(<Excalidraw />);
      const a = createTopAlignedBox("mang-a", 100, 100);
      const b = createTopAlignedBox("mang-b", 400, 100);
      API.setElements([a.box, a.txt, b.box, b.txt]);
      API.setAppState({
        stats: { open: true, panels: STATS_PANELS.elementProperties },
      });
      API.setSelectedElements([
        h.scene.getNonDeletedElement(a.box.id)!,
        h.scene.getNonDeletedElement(b.box.id)!,
      ]);

      const angleInput = getStatsInput("A")!;
      fireEvent.focus(angleInput);
      fireEvent.change(angleInput, { target: { value: "90" } });
      fireEvent.keyDown(angleInput, { key: KEYS.ENTER });

      const elementsMap = h.scene.getNonDeletedElementsMap();
      for (const pair of [a, b]) {
        const liveBox = h.scene.getNonDeletedElement(pair.box.id)!;
        const liveTxt = h.scene.getNonDeletedElement(
          pair.txt.id,
        ) as ExcalidrawTextElementWithContainer;
        const expected = computeBoundTextPosition(
          liveBox,
          liveTxt,
          elementsMap,
        );
        expect(liveTxt.x).toBeCloseTo(expected.x, 4);
        expect(liveTxt.y).toBeCloseTo(expected.y, 4);
      }
    });
  });

  describe("[P2-5/6] Stats getSceneChildrenByFrameId identity guard & Dimension renderEnvironment (#139b)", () => {
    it("returns null when given a cloned elementsMap with the same size as the live map", async () => {
      await render(<Excalidraw />);
      const frame = API.createElement({
        type: "frame",
        id: "id-guard-frame",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
      });
      API.setElements([frame]);
      const liveMap = h.scene.getNonDeletedElementsMap();
      const clonedMap = new Map(liveMap);

      expect(getSceneChildrenByFrameId(h.scene, liveMap)).not.toBeNull();
      expect(getSceneChildrenByFrameId(h.scene, clonedMap)).toBeNull();
    });

    it("passes app.renderEnvironment to resizeSingleElement in Stats Dimension", async () => {
      await render(<Excalidraw />);
      const rect = API.createElement({
        type: "rectangle",
        id: "dim-env-rect",
        x: 10,
        y: 10,
        width: 100,
        height: 80,
      });
      API.setElements([rect]);
      API.setAppState({
        stats: { open: true, panels: STATS_PANELS.elementProperties },
      });
      API.setSelectedElements([h.scene.getNonDeletedElement(rect.id)!]);

      const resizeSpy = vi.spyOn(elementModule, "resizeSingleElement");
      const wInput = getStatsInput("W")!;
      fireEvent.focus(wInput);
      fireEvent.change(wInput, { target: { value: "180" } });
      fireEvent.keyDown(wInput, { key: KEYS.ENTER });

      expect(resizeSpy).toHaveBeenCalled();
      const lastCallArgs = resizeSpy.mock.calls.at(-1)!;
      const optionsArg = lastCallArgs[lastCallArgs.length - 1] as {
        renderEnvironment?: unknown;
      };
      expect(optionsArg?.renderEnvironment).toBe(h.app.renderEnvironment);
    });
  });
});
