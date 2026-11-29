import { KEYS, MIN_FONT_SIZE, ROUNDNESS } from "@excalidraw/common";
import { getBoundTextElement } from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";

import type {
  ExcalidrawLinearElement,
  ExcalidrawTextContainer,
  ExcalidrawTextElementWithContainer,
} from "@excalidraw/element/types";

import {
  adjustBoundTextSize,
  convertElementTypePopupAtom,
  convertElementTypes,
} from "../components/ConvertElementTypePopup";
import { editorJotaiStore } from "../editor-jotai";
import { Excalidraw } from "../index";

import { API } from "./helpers/api";
import { Keyboard, UI } from "./helpers/ui";
import { act, fireEvent, render, within } from "./test-utils";

const { h } = window;

describe("convert element type", () => {
  beforeEach(async () => {
    await render(<Excalidraw handleKeyboardGlobally={true} />);
  });

  // #9662
  it("recalculates roundness type when switching between generic shapes", () => {
    const rectangle = API.createElement({
      type: "rectangle",
      roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS }, // Dooesn't matter as long as it is set
    });

    API.setElements([rectangle]);
    API.setSelectedElements([rectangle]);

    act(() => {
      convertElementTypes(h.app, {
        conversionType: "generic",
        nextType: "diamond",
      });
    });

    expect(h.elements[0].type).toBe("diamond");
    expect(h.elements[0].roundness?.type).toBe(ROUNDNESS.PROPORTIONAL_RADIUS);

    act(() => {
      convertElementTypes(h.app, {
        conversionType: "generic",
        nextType: "rectangle",
      });
    });

    expect(h.elements[0].type).toBe("rectangle");
    expect(h.elements[0].roundness?.type).toBe(ROUNDNESS.ADAPTIVE_RADIUS);
  });

  it.each([KEYS.ESCAPE, KEYS.ENTER])(
    "%s only closes the popup, keeping the selection and not editing",
    (key) => {
      const rectangle = API.createElement({ type: "rectangle" });
      API.setElements([rectangle]);
      API.setSelectedElements([rectangle]);

      act(() => {
        editorJotaiStore.set(convertElementTypePopupAtom, { type: "panel" });
      });

      Keyboard.keyPress(key);

      expect(editorJotaiStore.get(convertElementTypePopupAtom)).toBe(null);
      expect(h.state.selectedElementIds).toEqual({ [h.elements[0].id]: true });
      expect(h.state.editingTextElement).toBe(null);
      expect(h.elements.length).toBe(1);
    },
  );

  it("records a discrete undo entry when clicking a target shape in the popup", () => {
    const rectangle = UI.createElement("rectangle", {
      position: 0,
      size: 100,
    });
    expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(1);
    expect(h.elements[0].id).toBe(rectangle.id);
    expect(h.elements[0].type).toBe("rectangle");

    act(() => {
      h.app.updateEditorAtom(convertElementTypePopupAtom, { type: "panel" });
    });

    const popup = h.app.ownerDocument.querySelector<HTMLElement>(
      ".ConvertElementTypePopup",
    );
    expect(popup).not.toBeNull();
    const diamondBtn = within(popup!).getByTestId("toolbar-diamond");
    fireEvent.click(diamondBtn);

    expect(h.elements[0].type).toBe("diamond");

    // Undo should revert diamond -> rectangle, NOT delete the newly created shape.
    Keyboard.undo();
    const activeAfterUndo = h.elements.filter((el) => !el.isDeleted);
    expect(activeAfterUndo).toHaveLength(1);
    expect(activeAfterUndo[0].id).toBe(rectangle.id);
    expect(activeAfterUndo[0].type).toBe("rectangle");

    // Redo should restore diamond again.
    Keyboard.redo();
    const activeAfterRedo = h.elements.filter((el) => !el.isDeleted);
    expect(activeAfterRedo).toHaveLength(1);
    expect(activeAfterRedo[0].type).toBe("diamond");
  });

  it("records discrete undo entries for cached linear popup toggles", () => {
    const line = UI.createElement("line", {
      position: 0,
      size: 100,
    });
    expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(1);
    expect(h.elements[0].type).toBe("line");

    act(() => {
      h.app.updateEditorAtom(convertElementTypePopupAtom, { type: "panel" });
    });

    const popup = h.app.ownerDocument.querySelector<HTMLElement>(
      ".ConvertElementTypePopup",
    );
    expect(popup).not.toBeNull();

    // line -> sharpArrow -> line (cached)
    fireEvent.click(within(popup!).getByTestId("toolbar-sharpArrow"));
    expect(h.elements[0].type).toBe("arrow");

    fireEvent.click(within(popup!).getByTestId("toolbar-line"));
    expect(h.elements[0].type).toBe("line");

    // 1st Undo: line -> arrow
    Keyboard.undo();
    expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(1);
    expect(h.elements[0].id).toBe(line.id);
    expect(h.elements[0].type).toBe("arrow");

    // 2nd Undo: arrow -> line (original creation still intact)
    Keyboard.undo();
    expect(h.elements.filter((el) => !el.isDeleted)).toHaveLength(1);
    expect(h.elements[0].id).toBe(line.id);
    expect(h.elements[0].type).toBe("line");
  });

  it("keeps element version strictly monotonic and preserves live metadata on cached linear toggles", () => {
    const line = API.createElement({
      type: "line",
      x: 0,
      y: 0,
      width: 100,
      height: 30,
      strokeColor: "#111111",
      points: [pointFrom(0, 0), pointFrom(50, 30), pointFrom(100, 0)],
    });

    API.setElements([line]);
    API.setSelectedElements([line]);

    act(() => {
      h.app.updateEditorAtom(convertElementTypePopupAtom, { type: "panel" });
    });

    const popup = h.app.ownerDocument.querySelector<HTMLElement>(
      ".ConvertElementTypePopup",
    );
    expect(popup).not.toBeNull();

    const v1 = h.elements[0].version;

    // line -> sharpArrow
    fireEvent.click(within(popup!).getByTestId("toolbar-sharpArrow"));
    expect(h.elements[0].type).toBe("arrow");
    const v2 = h.elements[0].version;
    expect(v2).toBeGreaterThan(v1);

    // Mutate live metadata while the popup remains open
    act(() => {
      h.app.scene.mutateElement(h.elements[0], { strokeColor: "#ff0000" });
    });
    const v3 = h.elements[0].version;
    expect(v3).toBeGreaterThan(v2);

    // sharpArrow -> line (cache hit on original line): must NOT roll back version or clobber strokeColor
    fireEvent.click(within(popup!).getByTestId("toolbar-line"));
    const restoredLine = h.elements[0] as ExcalidrawLinearElement;
    expect(restoredLine.type).toBe("line");
    expect(restoredLine.version).toBeGreaterThan(v3);
    expect(restoredLine.strokeColor).toBe("#ff0000");
    expect(restoredLine.points).toEqual([
      pointFrom(0, 0),
      pointFrom(50, 30),
      pointFrom(100, 0),
    ]);

    const v4 = restoredLine.version;

    // Repeated round-trip through elbowArrow stays strictly monotonic
    fireEvent.click(within(popup!).getByTestId("toolbar-elbowArrow"));
    const v5 = h.elements[0].version;
    expect(v5).toBeGreaterThan(v4);

    fireEvent.click(within(popup!).getByTestId("toolbar-line"));
    const v6 = h.elements[0].version;
    expect(v6).toBeGreaterThan(v5);
    expect(h.elements[0].strokeColor).toBe("#ff0000");
  });

  it("does not mutate the live Scene.elementsMap in place before replaceAllElements during linear conversion", () => {
    const line = API.createElement({
      type: "line",
      x: 0,
      y: 0,
      width: 100,
      height: 0,
      points: [pointFrom(0, 0), pointFrom(100, 0)],
    });

    API.setElements([line]);
    API.setSelectedElements([line]);

    const liveElementsMap = h.app.scene.getElementsMapIncludingDeleted();
    const prevElement = liveElementsMap.get(line.id);
    expect(prevElement?.type).toBe("line");

    const origReplaceAll = h.app.scene.replaceAllElements.bind(h.app.scene);
    let sawLiveMapBeforeReplace: unknown = null;
    let passedDistinctContainer = false;
    const spy = vi
      .spyOn(h.app.scene, "replaceAllElements")
      .mockImplementation((nextElements, options) => {
        sawLiveMapBeforeReplace = liveElementsMap.get(line.id);
        passedDistinctContainer = nextElements !== liveElementsMap;
        return origReplaceAll(nextElements, options);
      });

    try {
      act(() => {
        convertElementTypes(h.app, {
          conversionType: "linear",
          nextType: "sharpArrow",
        });
      });
    } finally {
      spy.mockRestore();
    }

    expect(passedDistinctContainer).toBe(true);
    expect(sawLiveMapBeforeReplace).toBe(prevElement);
    expect(
      h.app.scene.getElementsMapIncludingDeleted().get(line.id)?.type,
    ).toBe("arrow");
  });

  it("wraps originalText when shrinking bound text and never drops fontSize below MIN_FONT_SIZE", () => {
    // 1. Multi-word bound text converting from wide rectangle to narrower diamond:
    //    wrapped into 2 lines it fits at fontSize 20; measuring unwrapped would keep shrinking to 0.
    const rectId = "rect-wrap-test";
    const textId = "text-wrap-test";
    const rect = API.createElement({
      id: rectId,
      type: "rectangle",
      x: 0,
      y: 0,
      width: 240,
      height: 120,
      boundElements: [{ id: textId, type: "text" }],
    });
    const boundText = API.createElement({
      id: textId,
      type: "text",
      containerId: rectId,
      x: 10,
      y: 45,
      width: 190,
      height: 27.5,
      fontSize: 22,
      text: "hello world foo bar",
    }) as ExcalidrawTextElementWithContainer;

    API.setElements([rect, boundText]);
    API.setSelectedElements([rect]);

    act(() => {
      h.app.updateEditorAtom(convertElementTypePopupAtom, { type: "panel" });
    });

    const popup = h.app.ownerDocument.querySelector<HTMLElement>(
      ".ConvertElementTypePopup",
    );
    expect(popup).not.toBeNull();

    fireEvent.click(within(popup!).getByTestId("toolbar-diamond"));

    const updatedText = getBoundTextElement(
      h.elements[0],
      h.app.scene.getNonDeletedElementsMap(),
    );
    expect(updatedText).not.toBeNull();
    expect(updatedText!.fontSize).toBe(20);
    expect(updatedText!.text).toBe("hello world\nfoo bar");

    // Converting back to rectangle re-wraps originalText and restores original fontSize (22) on 1 line.
    fireEvent.click(within(popup!).getByTestId("toolbar-rectangle"));
    const restoredText = getBoundTextElement(
      h.elements[0],
      h.app.scene.getNonDeletedElementsMap(),
    );
    expect(restoredText).not.toBeNull();
    expect(restoredText!.fontSize).toBe(22);
    expect(restoredText!.text).toBe("hello world foo bar");

    // 2. Tiny container where even MIN_FONT_SIZE overflows: must clamp at MIN_FONT_SIZE (never 0).
    const tinyDiamond = API.createElement({
      id: "tiny-diamond",
      type: "diamond",
      x: 0,
      y: 0,
      width: 16,
      height: 16,
      boundElements: [{ id: "tiny-text", type: "text" }],
    }) as ExcalidrawTextContainer;
    const tinyText = API.createElement({
      id: "tiny-text",
      type: "text",
      containerId: tinyDiamond.id,
      x: 0,
      y: 0,
      width: 120,
      height: 25,
      fontSize: 12,
      text: "UNBREAKABLEWORD",
    }) as ExcalidrawTextElementWithContainer;

    API.setElements([tinyDiamond, tinyText]);

    act(() => {
      adjustBoundTextSize(
        h.app.scene.getNonDeletedElement(
          tinyDiamond.id,
        ) as ExcalidrawTextContainer,
        h.app.scene.getNonDeletedElement(
          tinyText.id,
        ) as ExcalidrawTextElementWithContainer,
        h.app.scene,
        h.app.renderEnvironment,
      );
    });

    const finalTinyText = h.app.scene.getNonDeletedElement(
      tinyText.id,
    ) as ExcalidrawTextElementWithContainer;
    expect(finalTinyText.fontSize).toBeGreaterThanOrEqual(MIN_FONT_SIZE);
    expect(finalTinyText.fontSize).toBe(MIN_FONT_SIZE);
  });
});
