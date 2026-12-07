import { pointFrom } from "@excalidraw/math";
import { vi } from "vitest";

import {
  COLOR_PALETTE,
  DEFAULT_FONT_SIZE,
  DEFAULT_SIDEBAR,
  FONT_FAMILY,
  getLineHeight,
  ROUNDNESS,
  STICKY_NOTE_MAX_FONT_SIZE,
  DEFAULT_STICKY_NOTE_BG,
  STICKY_NOTE_MIN_FONT_SIZE,
} from "@excalidraw/common";
import * as commonModule from "@excalidraw/common";

import {
  getStickyNoteLayout,
  LinearElementEditor,
  newElementWith,
  validateFractionalIndices,
} from "@excalidraw/element";
import * as sizeHelpers from "@excalidraw/element";

import type { LocalPoint } from "@excalidraw/math";

import type {
  ExcalidrawStickyNoteElement,
  ExcalidrawArrowElement,
  ExcalidrawElement,
  ExcalidrawFreeDrawElement,
  ExcalidrawLinearElement,
  ExcalidrawSelectionElement,
  ExcalidrawTextElement,
  FractionalIndex,
} from "@excalidraw/element/types";
import type { NormalizedZoomValue } from "@excalidraw/excalidraw/types";

import { API } from "../helpers/api";
import * as restore from "../../data/restore";
import { getDefaultAppState } from "../../appState";
import { serializeAsJSON } from "../../data/json";

import type { ImportedDataState } from "../../data/types";
import type { LibraryItem, LibraryItem_v1, LibraryItems } from "../../types";

describe("restoreElements", () => {
  const mockSizeHelper = vi.spyOn(sizeHelpers, "isInvisiblySmallElement");

  beforeEach(() => {
    mockSizeHelper.mockReset();
  });

  afterAll(() => {
    mockSizeHelper.mockRestore();
  });

  it("basic restoreElements", () => {
    const textElement = API.createElement({ type: "text" });
    const rectElement = API.createElement({ type: "rectangle" });
    const elements = [textElement, rectElement];

    const restoredElements = restore.restoreElements(elements, null);
    expect(restoredElements.length).toBe(elements.length);
  });

  it.each([123, 0, null, undefined])(
    "restores created=%s without substituting load or last-update time",
    (created) => {
      const element = {
        ...API.createElement({
          type: "rectangle",
          index: "a0" as FractionalIndex,
        }),
        created,
        updated: 456,
      };
      // JSON removes undefined, matching files from clients predating created.
      const input: ImportedDataState = JSON.parse(
        JSON.stringify({ elements: [element] }),
      );
      const restored = restore.restoreElements(input.elements, null);

      expect(restored[0]).toMatchObject({
        id: element.id,
        created: created ?? null,
        updated: 456,
      });

      const exported: ImportedDataState = JSON.parse(
        serializeAsJSON(restored, getDefaultAppState(), {}, "local"),
      );
      expect(exported.elements?.[0]).toHaveProperty("created", created ?? null);
      expect(restore.restoreElements(exported.elements, null)).toEqual(
        restored,
      );
    },
  );

  it("preserves creation metadata when repairing duplicate element IDs", () => {
    const element = API.createElement({ type: "rectangle", created: 123 });
    const restored = restore.restoreElements(
      [element, { ...element, created: null }],
      null,
    );

    expect(restored.map(({ created }) => created)).toEqual([123, null]);
    expect(restored[0].id).not.toBe(restored[1].id);
  });

  it("should restore transparent sticky note stroke as black", () => {
    const stickyNote = {
      ...API.createElement({ type: "stickynote" }),
      strokeColor: COLOR_PALETTE.transparent,
    };

    const restoredElement = restore.restoreElements([stickyNote], null)[0];

    expect(restoredElement.strokeColor).toBe(COLOR_PALETTE.black);
  });

  it("when imported data state is null it should return an empty array of elements", () => {
    const restoredElements = restore.restoreElements(null, null);
    expect(restoredElements.length).toBe(0);
  });

  it("should return empty array when element is null", () => {
    expect(restore.restoreElements(null, null)).toStrictEqual([]);
  });

  it("should not call isInvisiblySmallElement when element is a selection element", () => {
    const selectionEl = { type: "selection" } as ExcalidrawElement;
    const restoreElements = restore.restoreElements([selectionEl], null);
    expect(restoreElements.length).toBe(0);
    expect(sizeHelpers.isInvisiblySmallElement).toBeCalledTimes(0);
  });

  it("should return empty array when input type is not supported", () => {
    const dummyNotSupportedElement: any = API.createElement({
      type: "text",
    });

    dummyNotSupportedElement.type = "not supported";
    expect(
      restore.restoreElements([dummyNotSupportedElement], null).length,
    ).toBe(0);
  });

  it("should return empty array when isInvisiblySmallElement is true", () => {
    const rectElement = API.createElement({ type: "rectangle" });
    mockSizeHelper.mockImplementation(() => true);

    expect(
      restore.restoreElements([rectElement], null, {
        deleteInvisibleElements: true,
      }),
    ).toEqual([expect.objectContaining({ isDeleted: true })]);
  });

  it("should restore text element correctly passing value for each attribute", () => {
    const textElement = API.createElement({
      type: "text",
      fontSize: 14,
      fontFamily: FONT_FAMILY.Virgil,
      text: "text",
      textAlign: "center",
      verticalAlign: "middle",
      id: "id-text01",
    });

    const restoredText = restore.restoreElements(
      [textElement],
      null,
    )[0] as ExcalidrawTextElement;

    expect(restoredText).toMatchSnapshot({
      seed: expect.any(Number),
      versionNonce: expect.any(Number),
    });
  });

  it("should not delete empty text element when opts.deleteInvisibleElements is not defined", () => {
    const textElement = API.createElement({
      type: "text",
      text: "",
      isDeleted: false,
    });

    const restoredElements = restore.restoreElements([textElement], null);

    expect(restoredElements).toEqual([
      expect.objectContaining({
        id: textElement.id,
        isDeleted: false,
      }),
    ]);
  });

  it("should restore text element correctly with unknown font family, null text and undefined alignment", () => {
    const textElement: any = API.createElement({
      type: "text",
      textAlign: undefined,
      verticalAlign: undefined,
      id: "id-text01",
    });

    textElement.text = null;
    textElement.font = "10 unknown";

    expect(textElement.isDeleted).toBe(false);
    const restoredText = restore.restoreElements([textElement], null, {
      deleteInvisibleElements: true,
    })[0] as ExcalidrawTextElement;
    expect(restoredText.isDeleted).toBe(true);
    expect(restoredText).toMatchSnapshot({
      seed: expect.any(Number),
      versionNonce: expect.any(Number),
    });
  });

  it("should detect the line height of a text element that only has the legacy font prop", () => {
    const textElement: any = API.createElement({
      type: "text",
      id: "id-text-legacy-font",
    });

    // a diagram old enough to carry `font` has none of the props that
    // replaced it
    delete textElement.fontSize;
    delete textElement.fontFamily;
    delete textElement.lineHeight;
    textElement.font = "20px Virgil";
    textElement.text = "hi";
    textElement.height = 50;

    const restoredText = restore.restoreElements(
      [textElement],
      null,
    )[0] as ExcalidrawTextElement;

    expect(restoredText.fontSize).toBe(20);
    expect(restoredText.fontFamily).toBe(FONT_FAMILY.Virgil);
    expect(restoredText.lineHeight).toBe(2.5);
  });

  it("should fall back to the font line height when it can't be detected", () => {
    const textElement: any = API.createElement({
      type: "text",
      id: "id-text-unusable-height",
    });

    delete textElement.lineHeight;
    textElement.text = "hi";
    textElement.height = "unknown";

    const restoredText = restore.restoreElements(
      [textElement],
      null,
    )[0] as ExcalidrawTextElement;

    expect(restoredText.lineHeight).toBe(getLineHeight(textElement.fontFamily));
  });

  it("should sanitize non-finite font sizes on text elements", () => {
    const textElement: any = API.createElement({
      type: "text",
      text: "text",
    });
    textElement.fontSize = NaN;
    textElement.baseFontSize = "abc";

    const restoredText = restore.restoreElements(
      [textElement],
      null,
    )[0] as ExcalidrawTextElement;

    expect(restoredText.fontSize).toBe(DEFAULT_FONT_SIZE);
    expect(restoredText.baseFontSize).toBe(null);
  });

  it("should clamp restored font ceilings to the sticky note maximum", () => {
    const textElement: any = API.createElement({
      type: "text",
      text: "text",
    });
    textElement.baseFontSize = 1e20;

    const restoredText = restore.restoreElements(
      [textElement],
      null,
    )[0] as ExcalidrawTextElement;

    expect(restoredText.baseFontSize).toBe(STICKY_NOTE_MAX_FONT_SIZE);
  });

  it("should clear a font ceiling on text that is not bound to a sticky note", () => {
    // generic binding repair (duplication, history) can detach a label without
    // touching its ceiling; restore reconciles it against the container
    const textElement: any = API.createElement({
      type: "text",
      text: "text",
      fontSize: 20,
    });
    textElement.baseFontSize = 28;

    const restoredText = restore.restoreElements([textElement], null, {
      repairBindings: true,
    })[0] as ExcalidrawTextElement;

    expect(restoredText.baseFontSize).toBe(null);
  });

  it("should seed the font ceiling and a visible stroke on a sticky note label", () => {
    const stickyNote = API.createElement({
      type: "stickynote",
      id: "sticky",
      boundElements: [{ type: "text", id: "label" }],
    });
    const label: any = {
      ...API.createElement({
        type: "text",
        id: "label",
        text: "text",
        fontSize: 20,
        containerId: "sticky",
      }),
      strokeColor: COLOR_PALETTE.transparent,
    };
    delete label.baseFontSize;

    const restored = restore.restoreElements([stickyNote, label], null, {
      repairBindings: true,
    });
    const restoredLabel = restored.find(
      (element) => element.id === "label",
    ) as ExcalidrawTextElement;

    expect(restoredLabel.baseFontSize).toBe(20);
    expect(restoredLabel.strokeColor).toBe(COLOR_PALETTE.black);
  });

  it("should give a note its label's color when the two drifted apart", () => {
    const stickyNote = API.createElement({
      type: "stickynote",
      id: "sticky",
      strokeColor: COLOR_PALETTE.black,
      boundElements: [{ type: "text", id: "label" }],
    });
    const label = API.createElement({
      type: "text",
      id: "label",
      text: "text",
      fontSize: 20,
      containerId: "sticky",
      strokeColor: COLOR_PALETTE.red[4],
    });

    const restored = restore.restoreElements([stickyNote, label], null, {
      repairBindings: true,
    });

    expect(
      restored.find((element) => element.id === "sticky")!.strokeColor,
    ).toBe(COLOR_PALETTE.red[4]);
    expect(
      restored.find((element) => element.id === "label")!.strokeColor,
    ).toBe(COLOR_PALETTE.red[4]);
  });

  it("should restore the sticky note defaults and top-pick slots", () => {
    const restored = restore.restoreAppState(
      {
        currentItemStickynoteBackgroundColor: COLOR_PALETTE.transparent,
        currentItemStickynoteStrokeColor: COLOR_PALETTE.transparent,
        colorTopPicks: { stickyNoteBackground: ["#fcc2d7", "#b2f2bb"] },
      } as any,
      null,
    );

    expect(restored.currentItemStickynoteBackgroundColor).toBe(
      DEFAULT_STICKY_NOTE_BG,
    );
    expect(restored.currentItemStickynoteStrokeColor).toBe(COLOR_PALETTE.black);
    expect(restored.colorTopPicks.stickyNoteBackground).toEqual([
      "#fcc2d7",
      "#b2f2bb",
    ]);
    expect(restored.colorTopPicks.stickyNoteStroke).toBe(null);
  });

  it("should refit a sticky note together with its label when refreshing dimensions", () => {
    const stickyNote = API.createElement({
      type: "stickynote",
      id: "sticky",
      width: 250,
      height: 250,
      baseHeight: 250,
      boundElements: [{ type: "text", id: "label" }],
    });
    const label = API.createElement({
      type: "text",
      id: "label",
      text: Array(40).fill("abcdefghijklmnopqrstuvwx").join("\n"),
      fontSize: 28,
      containerId: "sticky",
    });

    const restored = restore.restoreElements([stickyNote, label], null, {
      repairBindings: true,
      refreshDimensions: true,
    });
    const note = restored.find(
      (element) => element.id === "sticky",
    ) as ExcalidrawStickyNoteElement;
    const text = restored.find(
      (element) => element.id === "label",
    ) as ExcalidrawTextElement;

    // both halves: the note grew for the text at the minimum font, the base
    // is untouched, and the pair agrees with the layout
    expect(note.baseHeight).toBe(250);
    expect(note.height).toBeGreaterThan(250);
    expect(text.fontSize).toBe(STICKY_NOTE_MIN_FONT_SIZE);
    expect(text.baseFontSize).toBe(28);
    expect(note.height).toBeCloseTo(
      getStickyNoteLayout(note, text).container.height,
    );
  });

  it("should restore freedraw element correctly", () => {
    const freedrawElement = API.createElement({
      type: "freedraw",
      id: "id-freedraw01",
      points: [pointFrom(0, 0), pointFrom(10, 10)],
    });

    const restoredFreedraw = restore.restoreElements(
      [freedrawElement],
      null,
    )[0] as ExcalidrawFreeDrawElement;

    expect(restoredFreedraw).toMatchSnapshot({
      seed: expect.any(Number),
      versionNonce: expect.any(Number),
    });
  });

  it("should restore only valid freedraw points and keep pressures aligned", () => {
    const freedrawElement = API.createElement({
      type: "freedraw",
      id: "id-freedraw-invalid-points",
      points: [pointFrom(0, 0), pointFrom(10, 10)],
    });

    const restoredFreedraw = restore.restoreElements(
      [
        {
          ...freedrawElement,
          simulatePressure: false,
          points: [
            pointFrom(0, 0),
            [Infinity, 10],
            null,
            pointFrom(20, 20),
            [NaN, 30],
            [40, null],
          ],
          pressures: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6],
        } as any,
      ],
      null,
    )[0] as ExcalidrawFreeDrawElement;

    expect(restoredFreedraw.points).toEqual([
      pointFrom(0, 0),
      pointFrom(20, 20),
    ]);
    expect(restoredFreedraw.pressures).toEqual([0.1, 0.4]);
  });

  it("should restore freedraw stroke variability", () => {
    const freedrawElement = API.createElement({
      type: "freedraw",
      id: "id-freedraw-mode",
      points: [pointFrom(0, 0), pointFrom(10, 10)],
    });

    const [missing, bogusString, bogusNumber, valid, variable] =
      restore.restoreElements(
        [
          { ...freedrawElement, id: "missing", strokeOptions: undefined },
          {
            ...freedrawElement,
            id: "bogusString",
            strokeOptions: { variability: "scribble" },
          },
          {
            ...freedrawElement,
            id: "bogusNumber",
            strokeOptions: { variability: 42 },
          },
          {
            ...freedrawElement,
            id: "valid",
            strokeOptions: { variability: "constant", streamline: 0.8 },
          },
          {
            ...freedrawElement,
            id: "variable",
            strokeOptions: { variability: "variable", streamline: 0.8 },
          },
        ] as any,
        null,
      ) as ExcalidrawFreeDrawElement[];

    expect(missing.strokeOptions?.variability).toBe("variable");
    expect(bogusString.strokeOptions?.variability).toBe("variable");
    expect(bogusNumber.strokeOptions?.variability).toBe("variable");
    expect(valid.strokeOptions?.variability).toBe("constant");
    expect(variable.strokeOptions?.variability).toBe("variable");
    expect(missing.strokeOptions?.streamline).toBe(0.5);
    expect(bogusString.strokeOptions?.streamline).toBe(0.5);
    expect(bogusNumber.strokeOptions?.streamline).toBe(0.5);
    expect(valid.strokeOptions?.streamline).toBe(0.8);
    expect(variable.strokeOptions?.streamline).toBe(0.8);
  });

  it("should restore line and draw elements correctly", () => {
    const lineElement = API.createElement({ type: "line", id: "id-line01" });

    const drawElement: any = API.createElement({
      type: "line",
      id: "id-draw01",
    });
    drawElement.type = "draw";

    const restoredElements = restore.restoreElements(
      [lineElement, drawElement],
      null,
    );

    const restoredLine = restoredElements[0] as ExcalidrawLinearElement;
    const restoredDraw = restoredElements[1] as ExcalidrawLinearElement;

    expect(restoredLine).toMatchSnapshot({
      seed: expect.any(Number),
      versionNonce: expect.any(Number),
    });
    expect(restoredDraw).toMatchSnapshot({
      seed: expect.any(Number),
      versionNonce: expect.any(Number),
    });
  });

  it("should restore arrow element correctly", () => {
    const arrowElement = API.createElement({ type: "arrow", id: "id-arrow01" });

    const restoredElements = restore.restoreElements([arrowElement], null);

    const restoredArrow = restoredElements[0] as ExcalidrawLinearElement;

    expect(restoredArrow).toMatchSnapshot({
      seed: expect.any(Number),
      versionNonce: expect.any(Number),
    });
  });

  it("should normalize legacy crowfoot arrowheads on restore", () => {
    const arrowElement = API.createElement({
      type: "arrow",
    });

    const restoredArrow = restore.restoreElements(
      [
        {
          ...arrowElement,
          startArrowhead: "crowfoot_one",
          endArrowhead: "crowfoot_one_or_many",
        } as any,
      ],
      null,
    )[0] as ExcalidrawLinearElement;

    expect(restoredArrow.startArrowhead).toBe("cardinality_one");
    expect(restoredArrow.endArrowhead).toBe("cardinality_one_or_many");
  });

  it("should strip the leaked `moveMidPointsWithElement` prop from linear elements", () => {
    const arrowElement = API.createElement({ type: "arrow" });
    const lineElement = API.createElement({ type: "line" });

    const restoredElements = restore.restoreElements(
      [
        { ...arrowElement, moveMidPointsWithElement: false } as any,
        { ...lineElement, moveMidPointsWithElement: true } as any,
      ],
      null,
    );

    expect(restoredElements).toHaveLength(2);
    for (const element of restoredElements) {
      expect(element).not.toHaveProperty("moveMidPointsWithElement");
    }
  });

  it("should strip element if restore fails", () => {
    const rect1 = API.createElement({
      type: "rectangle",
      boundElements: [],
    });
    const rect2 = API.createElement({
      type: "rectangle",
      boundElements: [],
    });

    // define getter for a property we access during restoreElement that throws
    Object.defineProperty(rect2, "seed", {
      get: () => {
        throw new Error("FORBIDDEN!");
      },
    });

    const restoredElements = restore.restoreElements([rect1, rect2], null);

    expect(restoredElements.length).toBe(1);

    expect(restoredElements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: rect1.id,
        }),
      ]),
    );
  });

  it("should remove imperceptibly small elements", () => {
    const arrowElement = API.createElement({
      type: "arrow",
      points: [
        [0, 0],
        [0.02, 0.05],
      ] as LocalPoint[],
      x: 0,
      y: 0,
    });

    const restoredElements = restore.restoreElements([arrowElement], null, {
      deleteInvisibleElements: true,
    });

    const restoredArrow = restoredElements[0] as
      | ExcalidrawArrowElement
      | undefined;

    expect(restoredArrow).not.toBeUndefined();
    expect(restoredArrow?.isDeleted).toBe(true);
  });

  it("should keep 'imperceptibly' small freedraw/line elements", () => {
    const freedrawElement = API.createElement({
      type: "freedraw",
      points: [
        [0, 0],
        [0.0001, 0.0001],
      ] as LocalPoint[],
      x: 0,
      y: 0,
    });
    const lineElement = API.createElement({
      type: "line",
      points: [
        [0, 0],
        [0.0001, 0.0001],
      ] as LocalPoint[],
      x: 0,
      y: 0,
    });

    const restoredElements = restore.restoreElements(
      [freedrawElement, lineElement],
      null,
    );

    expect(restoredElements).toEqual([
      expect.objectContaining({ id: freedrawElement.id }),
      expect.objectContaining({ id: lineElement.id }),
    ]);
  });

  it("should restore loop linears correctly", () => {
    const linearElement = API.createElement({
      type: "line",
      points: [
        [0, 0],
        [100, 100],
        [100, 200],
        [0, 0],
      ] as LocalPoint[],
      x: 0,
      y: 0,
    });
    const arrowElement = API.createElement({
      type: "arrow",
      points: [
        [0, 0],
        [100, 100],
        [100, 200],
        [0, 0],
      ] as LocalPoint[],
      x: 500,
      y: 500,
    });

    const restoredElements = restore.restoreElements(
      [linearElement, arrowElement],
      null,
    );

    const restoredLinear = restoredElements[0] as
      | ExcalidrawLinearElement
      | undefined;
    const restoredArrow = restoredElements[1] as
      | ExcalidrawArrowElement
      | undefined;

    expect(restoredLinear?.type).toBe("line");
    expect(restoredLinear?.points).toEqual([
      [0, 0],
      [100, 100],
      [100, 200],
      [0, 0],
    ] as LocalPoint[]);
    expect(restoredArrow?.type).toBe("arrow");
    expect(restoredArrow?.points).toEqual([
      [0, 0],
      [100, 100],
      [100, 200],
      [0, 0],
    ] as LocalPoint[]);
  });

  it('should set arrow element endArrowHead as "arrow" when arrow element endArrowHead is null', () => {
    const arrowElement = API.createElement({ type: "arrow" });
    const restoredElements = restore.restoreElements([arrowElement], null);

    const restoredArrow = restoredElements[0] as ExcalidrawLinearElement;

    expect(arrowElement.endArrowhead).toBe(restoredArrow.endArrowhead);
  });

  it('should set arrow element endArrowHead as "arrow" when arrow element endArrowHead is undefined', () => {
    const arrowElement = API.createElement({ type: "arrow" });
    Object.defineProperty(arrowElement, "endArrowhead", {
      get: vi.fn(() => undefined),
    });

    const restoredElements = restore.restoreElements([arrowElement], null);

    const restoredArrow = restoredElements[0] as ExcalidrawLinearElement;

    expect(restoredArrow.endArrowhead).toBe("arrow");
  });

  it("when element.points of a line element is not an array", () => {
    const lineElement: any = API.createElement({
      type: "line",
      width: 100,
      height: 200,
    });

    lineElement.points = "not an array";

    const expectedLinePoints = [
      [0, 0],
      [lineElement.width, lineElement.height],
    ];

    const restoredLine = restore.restoreElements(
      [lineElement],
      null,
    )[0] as ExcalidrawLinearElement;

    expect(restoredLine.points).toMatchObject(expectedLinePoints);
  });

  it("should restore only valid linear points", () => {
    const lineElement: any = API.createElement({
      type: "line",
      x: 10,
      y: 20,
      width: 100,
      height: 200,
    });
    const arrowElement: any = API.createElement({
      type: "arrow",
      width: 100,
      height: 200,
    });

    lineElement.points = [
      [2, 3],
      null,
      [Infinity, 4],
      [5, 7],
      [NaN, 8],
      [9, null],
    ];
    arrowElement.points = [
      [null, 0],
      [Infinity, 4],
    ];

    const restoredElements = restore.restoreElements(
      [lineElement, arrowElement],
      null,
    );
    const restoredLine = restoredElements[0] as ExcalidrawLinearElement;
    const restoredArrow = restoredElements[1] as ExcalidrawArrowElement;

    expect(restoredLine.points).toEqual([pointFrom(0, 0), pointFrom(3, 4)]);
    expect(restoredLine.x).toBe(12);
    expect(restoredLine.y).toBe(23);
    expect(restoredLine.width).toBe(3);
    expect(restoredLine.height).toBe(4);

    expect(restoredArrow.points).toEqual([
      pointFrom(0, 0),
      pointFrom(100, 200),
    ]);
  });

  it("should mark extremely large linear elements as deleted to avoid freezing", () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    // a degenerate line with astronomical coordinates (see #11497)
    const hugeLine: any = API.createElement({
      type: "line",
      x: 419048829414166,
      y: 8484,
    });
    hugeLine.points = [
      [0, 0],
      [-302985021938436, 0],
      [-838097658820234, 30],
    ];

    const hugeArrow: any = API.createElement({ type: "arrow" });
    hugeArrow.points = [
      [0, 0],
      [900000, 0],
    ];

    const normalLine: any = API.createElement({ type: "line" });
    normalLine.points = [
      [0, 0],
      [100, 200],
    ];

    const [restoredLine, restoredArrow, restoredNormal] =
      restore.restoreElements([hugeLine, hugeArrow, normalLine], null);

    expect(restoredLine.isDeleted).toBe(true);
    expect(restoredLine.width).toBe(100);
    expect(restoredLine.height).toBe(100);

    expect(restoredArrow.isDeleted).toBe(true);
    expect(restoredArrow.width).toBe(100);
    expect(restoredArrow.height).toBe(100);

    expect(restoredNormal.isDeleted).toBe(false);
    expect(restoredNormal.width).toBe(100);
    expect(restoredNormal.height).toBe(200);

    consoleError.mockRestore();
  });

  it("when the number of points of a line is greater or equal 2", () => {
    const lineElement_0 = API.createElement({
      type: "line",
      width: 100,
      height: 200,
      x: 10,
      y: 20,
    });
    const lineElement_1 = API.createElement({
      type: "line",
      width: 200,
      height: 400,
      x: 30,
      y: 40,
    });

    const pointsEl_0 = [
      [0, 0],
      [1, 1],
    ];
    Object.defineProperty(lineElement_0, "points", {
      get: vi.fn(() => pointsEl_0),
    });

    const pointsEl_1 = [
      [3, 4],
      [5, 6],
    ];
    Object.defineProperty(lineElement_1, "points", {
      get: vi.fn(() => pointsEl_1),
    });

    const restoredElements = restore.restoreElements(
      [lineElement_0, lineElement_1],
      null,
    );

    const restoredLine_0 = restoredElements[0] as ExcalidrawLinearElement;
    const restoredLine_1 = restoredElements[1] as ExcalidrawLinearElement;

    expect(restoredLine_0.points).toMatchObject(pointsEl_0);

    const offsetX = pointsEl_1[0][0];
    const offsetY = pointsEl_1[0][1];
    const restoredPointsEl1 = [
      [pointsEl_1[0][0] - offsetX, pointsEl_1[0][1] - offsetY],
      [pointsEl_1[1][0] - offsetX, pointsEl_1[1][1] - offsetY],
    ];
    expect(restoredLine_1.points).toMatchObject(restoredPointsEl1);
    expect(restoredLine_1.x).toBe(lineElement_1.x + offsetX);
    expect(restoredLine_1.y).toBe(lineElement_1.y + offsetY);
  });

  it("should restore correctly with rectangle, ellipse and diamond elements", () => {
    const types = ["rectangle", "ellipse", "diamond"];

    const elements: ExcalidrawElement[] = [];
    let idCount = 0;
    types.forEach((elType) => {
      idCount += 1;
      const element = API.createElement({
        type: elType as "rectangle" | "ellipse" | "diamond" | "embeddable",
        id: idCount.toString(),
        fillStyle: "cross-hatch",
        strokeWidth: 2,
        strokeStyle: "dashed",
        roughness: 2,
        opacity: 10,
        x: 10,
        y: 20,
        strokeColor: "red",
        backgroundColor: "blue",
        width: 100,
        height: 200,
        groupIds: ["1", "2", "3"],
        roundness: { type: ROUNDNESS.PROPORTIONAL_RADIUS },
      });

      elements.push(element);
    });

    const restoredElements = restore.restoreElements(elements, null);

    expect(restoredElements[0]).toMatchSnapshot({
      seed: expect.any(Number),
      versionNonce: expect.any(Number),
    });
    expect(restoredElements[1]).toMatchSnapshot({
      seed: expect.any(Number),
      versionNonce: expect.any(Number),
    });
    expect(restoredElements[2]).toMatchSnapshot({
      seed: expect.any(Number),
      versionNonce: expect.any(Number),
    });
  });

  it("bump versions of local duplicate elements when supplied", () => {
    const rectangle = API.createElement({ type: "rectangle" }); // version=1
    const ellipse = API.createElement({ type: "ellipse" });
    const rectangle_modified = newElementWith(rectangle as ExcalidrawElement, {
      isDeleted: true,
    }); // version=2

    const restoredElements = restore.bumpElementVersions(
      restore.restoreElements([rectangle, ellipse], null),
      [rectangle_modified],
    );

    expect(restoredElements[0].id).toBe(rectangle.id);
    expect(restoredElements[0].versionNonce).not.toBe(rectangle.versionNonce);
    expect(restoredElements).toEqual([
      expect.objectContaining({
        id: rectangle.id,
        version: rectangle_modified.version + 1,
      }),
      expect.objectContaining({
        id: ellipse.id,
        version: ellipse.version + 1,
      }),
    ]);
  });

  it("bump versions of local duplicate elements when supplied even if both have same version", () => {
    const rectangle = API.createElement({ type: "rectangle" });

    const restored_rectangle_1 = restore.restoreElements([rectangle], null)[0];
    const restored_rectangle_2 = restore.restoreElements(
      [restored_rectangle_1],
      null,
    )[0];

    // restored rectangle version should be +1 because of re-index
    expect(rectangle.version).not.toBe(restored_rectangle_1.version);

    // restoring it again shouldn't re-index again
    expect(restored_rectangle_1.version).toBe(restored_rectangle_2.version);
    expect(restored_rectangle_1.versionNonce).toBe(
      restored_rectangle_2.versionNonce,
    );

    const modified_rectangle_1 = newElementWith(restored_rectangle_1, {
      width: 500,
    });
    const modified_rectangle_2 = newElementWith(restored_rectangle_2, {
      width: 600,
    });

    const restoredElements = restore.bumpElementVersions(
      restore.restoreElements([modified_rectangle_1], null),
      [modified_rectangle_2],
    );

    expect(restoredElements[0].id).toBe(rectangle.id);
    expect(restoredElements[0].id).toBe(modified_rectangle_1.id);
    expect(restoredElements[0].versionNonce).not.toBe(
      modified_rectangle_1.versionNonce,
    );
    expect(restoredElements[0].version).toBe(modified_rectangle_2.version + 1);
  });
});

describe("restoreAppState", () => {
  it("should restore freedraw mode app state values", () => {
    expect(
      restore.restoreAppState(
        { currentItemStrokeVariability: "constant" } as any,
        null,
      ).currentItemStrokeVariability,
    ).toBe("constant");
    expect(
      restore.restoreAppState(
        { currentItemStrokeVariability: "variable" } as any,
        null,
      ).currentItemStrokeVariability,
    ).toBe("variable");
  });

  it("when appState is null it should return the local app state property", () => {
    const stubLocalAppState = getDefaultAppState();
    stubLocalAppState.cursorButton = "down";
    stubLocalAppState.name = "local app state";

    const restoredAppState = restore.restoreAppState(null, stubLocalAppState);
    expect(restoredAppState.cursorButton).toBe(stubLocalAppState.cursorButton);
    expect(restoredAppState.name).toBe(stubLocalAppState.name);
  });

  it("when local appState is null but imported app state is supplied", () => {
    const stubImportedAppState = getDefaultAppState();
    stubImportedAppState.cursorButton = "down";
    stubImportedAppState.name = "imported app state";

    const importedDataState = {} as ImportedDataState;
    importedDataState.appState = stubImportedAppState;

    const restoredAppState = restore.restoreAppState(
      importedDataState.appState,
      null,
    );
    expect(restoredAppState.cursorButton).toBe("up");
    expect(restoredAppState.name).toBe(stubImportedAppState.name);
  });

  it("should restore with imported data", () => {
    const stubImportedAppState = getDefaultAppState();
    stubImportedAppState.activeTool.type = "selection";
    stubImportedAppState.cursorButton = "down";
    stubImportedAppState.name = "imported app state";

    const stubLocalAppState = getDefaultAppState();
    stubLocalAppState.activeTool.type = "rectangle";
    stubLocalAppState.cursorButton = "up";
    stubLocalAppState.name = "local app state";

    const restoredAppState = restore.restoreAppState(
      stubImportedAppState,
      stubLocalAppState,
    );
    expect(restoredAppState.activeTool).toEqual(
      stubImportedAppState.activeTool,
    );
    expect(restoredAppState.cursorButton).toBe("up");
    expect(restoredAppState.name).toBe(stubImportedAppState.name);
  });

  it("should migrate legacy current item stroke width to stroke width key", () => {
    const stubImportedAppState = {
      ...getDefaultAppState(),
      currentItemStrokeWidth: 4,
      currentItemStrokeWidthKey: undefined,
    } as any;

    const restoredAppState = restore.restoreAppState(
      stubImportedAppState,
      null,
    );

    expect(restoredAppState.currentItemStrokeWidthKey).toBe("bold");
  });

  it("should restore transparent current sticky note stroke as black", () => {
    const restoredAppState = restore.restoreAppState(
      {
        currentItemStickynoteStrokeColor: COLOR_PALETTE.transparent,
      } as any,
      null,
    );

    expect(restoredAppState.currentItemStickynoteStrokeColor).toBe(
      COLOR_PALETTE.black,
    );
  });

  it("should restore with current app state when imported data state is undefined", () => {
    const stubImportedAppState = {
      ...getDefaultAppState(),
      cursorButton: undefined,
      name: undefined,
    };

    const stubLocalAppState = getDefaultAppState();
    stubLocalAppState.cursorButton = "down";
    stubLocalAppState.name = "local app state";

    const restoredAppState = restore.restoreAppState(
      stubImportedAppState,
      stubLocalAppState,
    );
    expect(restoredAppState.cursorButton).toBe(stubLocalAppState.cursorButton);
    expect(restoredAppState.name).toBe(stubLocalAppState.name);
  });

  it("should return imported data when local app state is null", () => {
    const stubImportedAppState = getDefaultAppState();
    stubImportedAppState.cursorButton = "down";
    stubImportedAppState.name = "imported app state";

    const restoredAppState = restore.restoreAppState(
      stubImportedAppState,
      null,
    );
    expect(restoredAppState.cursorButton).toBe("up");
    expect(restoredAppState.name).toBe(stubImportedAppState.name);
  });

  it("should return local app state when imported data state is null", () => {
    const stubLocalAppState = getDefaultAppState();
    stubLocalAppState.cursorButton = "down";
    stubLocalAppState.name = "local app state";

    const restoredAppState = restore.restoreAppState(null, stubLocalAppState);
    expect(restoredAppState.cursorButton).toBe(stubLocalAppState.cursorButton);
    expect(restoredAppState.name).toBe(stubLocalAppState.name);
  });

  it("should return default app state when imported data state and local app state are undefined", () => {
    const stubImportedAppState = {
      ...getDefaultAppState(),
      cursorButton: undefined,
    };

    const stubLocalAppState = {
      ...getDefaultAppState(),
      cursorButton: undefined,
    };

    const restoredAppState = restore.restoreAppState(
      stubImportedAppState,
      stubLocalAppState,
    );
    expect(restoredAppState.cursorButton).toBe(
      getDefaultAppState().cursorButton,
    );
  });

  it("should return default app state when imported data state and local app state are null", () => {
    const restoredAppState = restore.restoreAppState(null, null);
    expect(restoredAppState.cursorButton).toBe(
      getDefaultAppState().cursorButton,
    );
  });

  it("when imported data state has a not allowed Excalidraw Element Types", () => {
    const stubImportedAppState: any = getDefaultAppState();

    stubImportedAppState.activeTool = "not allowed Excalidraw Element Types";
    const stubLocalAppState = getDefaultAppState();

    const restoredAppState = restore.restoreAppState(
      stubImportedAppState,
      stubLocalAppState,
    );
    expect(restoredAppState.activeTool.type).toBe("selection");
  });

  describe("with zoom in imported data state", () => {
    it("when imported data state has zoom as a number", () => {
      const stubImportedAppState: any = getDefaultAppState();

      stubImportedAppState.zoom = 10;

      const stubLocalAppState = getDefaultAppState();

      const restoredAppState = restore.restoreAppState(
        stubImportedAppState,
        stubLocalAppState,
      );

      expect(restoredAppState.zoom.value).toBe(10);
    });

    it("when the zoom of imported data state is not a number", () => {
      const stubImportedAppState = getDefaultAppState();
      stubImportedAppState.zoom = {
        value: 10 as NormalizedZoomValue,
      };

      const stubLocalAppState = getDefaultAppState();

      const restoredAppState = restore.restoreAppState(
        stubImportedAppState,
        stubLocalAppState,
      );

      expect(restoredAppState.zoom.value).toBe(10);
      expect(restoredAppState.zoom).toMatchObject(stubImportedAppState.zoom);
    });

    it("when the zoom of imported data state zoom is null", () => {
      const stubImportedAppState = getDefaultAppState();

      Object.defineProperty(stubImportedAppState, "zoom", {
        get: vi.fn(() => null),
      });

      const stubLocalAppState = getDefaultAppState();

      const restoredAppState = restore.restoreAppState(
        stubImportedAppState,
        stubLocalAppState,
      );

      expect(restoredAppState.zoom).toMatchObject(getDefaultAppState().zoom);
    });
  });

  it("should handle appState.openSidebar legacy values", () => {
    expect(restore.restoreAppState({}, null).openSidebar).toBe(null);
    expect(
      restore.restoreAppState({ openSidebar: "library" } as any, null)
        .openSidebar,
    ).toEqual({ name: DEFAULT_SIDEBAR.name });
    expect(
      restore.restoreAppState({ openSidebar: "xxx" } as any, null).openSidebar,
    ).toEqual({ name: DEFAULT_SIDEBAR.name });
    // while "library" was our legacy sidebar name, we can't assume it's legacy
    // value as it may be some host app's custom sidebar name ¯\_(ツ)_/¯
    expect(
      restore.restoreAppState({ openSidebar: { name: "library" } } as any, null)
        .openSidebar,
    ).toEqual({ name: "library" });
    expect(
      restore.restoreAppState(
        { openSidebar: { name: DEFAULT_SIDEBAR.name, tab: "ola" } } as any,
        null,
      ).openSidebar,
    ).toEqual({ name: DEFAULT_SIDEBAR.name, tab: "ola" });
  });
});

describe("repairing bindings", () => {
  it.each(["arrow", "rectangle"] as const)(
    "should repair bound %s label order and fractional index",
    (containerType) => {
      const container = API.createElement({
        type: containerType,
        id: "container",
        index: "b2f" as ExcalidrawElement["index"],
        boundElements: [{ type: "text", id: "label" }],
      });
      const label = API.createElement({
        type: "text",
        id: "label",
        index: "b2a" as ExcalidrawElement["index"],
        containerId: container.id,
      });

      const restoredElements = restore.restoreElements(
        [label, container],
        null,
        {
          repairBindings: true,
        },
      );

      expect(restoredElements.map((element) => element.id)).toEqual([
        container.id,
        label.id,
      ]);
      expect(restoredElements[0].index).toBe(container.index);
      expect(restoredElements[1].index! > restoredElements[0].index!).toBe(
        true,
      );
    },
  );

  it("should strip arrow binding if repair throws", () => {
    const container = API.createElement({
      type: "rectangle",
      boundElements: [],
    });
    const arrowElement = API.createElement({
      type: "arrow",
      id: "id-arrow01",
      endBinding: {
        elementId: container.id,
        fixedPoint: [0.5, 0.5],
        mode: "inside",
      },
    });

    Object.assign(container, {
      boundElements: [{ type: "arrow", id: arrowElement.id }],
    });
    // make invalid binding -> throws during repair
    Object.assign(arrowElement, {
      endBinding: {
        // invalid reference
        elementId: 42,
      },
    });

    const restoredElements = restore.restoreElements(
      [arrowElement, container],
      null,
    );

    expect(restoredElements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: arrowElement.id,
          endBinding: null,
        }),
        expect.objectContaining({
          id: container.id,
        }),
      ]),
    );

    const restoredArrow = restoredElements[0] as ExcalidrawLinearElement;

    expect(restoredArrow).toMatchSnapshot({
      seed: expect.any(Number),
      versionNonce: expect.any(Number),
      // endBinding: expect.any(Object),
    });
  });

  it("should repair container boundElements when repair is true", () => {
    const container = API.createElement({
      type: "rectangle",
      boundElements: [],
    });
    const boundElement = API.createElement({
      type: "text",
      containerId: container.id,
    });

    expect(container.boundElements).toEqual([]);

    let restoredElements = restore.restoreElements(
      [container, boundElement],
      null,
    );

    expect(restoredElements).toEqual([
      expect.objectContaining({
        id: container.id,
        boundElements: [],
      }),
      expect.objectContaining({
        id: boundElement.id,
        containerId: container.id,
      }),
    ]);

    restoredElements = restore.restoreElements(
      [container, boundElement],
      null,
      { repairBindings: true },
    );

    expect(restoredElements).toEqual([
      expect.objectContaining({
        id: container.id,
        boundElements: [{ type: boundElement.type, id: boundElement.id }],
      }),
      expect.objectContaining({
        id: boundElement.id,
        containerId: container.id,
      }),
    ]);
  });

  it("should repair containerId of boundElements when repair is true", () => {
    const boundElement = API.createElement({
      type: "text",
      containerId: null,
    });
    const container = API.createElement({
      type: "rectangle",
      boundElements: [{ type: boundElement.type, id: boundElement.id }],
    });

    let restoredElements = restore.restoreElements(
      [container, boundElement],
      null,
    );

    expect(restoredElements).toEqual([
      expect.objectContaining({
        id: container.id,
        boundElements: [{ type: boundElement.type, id: boundElement.id }],
      }),
      expect.objectContaining({
        id: boundElement.id,
        containerId: null,
      }),
    ]);

    restoredElements = restore.restoreElements(
      [container, boundElement],
      null,
      { repairBindings: true },
    );

    expect(restoredElements).toEqual([
      expect.objectContaining({
        id: container.id,
        boundElements: [{ type: boundElement.type, id: boundElement.id }],
      }),
      expect.objectContaining({
        id: boundElement.id,
        containerId: container.id,
      }),
    ]);
  });

  it("should ignore bound element if deleted", () => {
    const container = API.createElement({
      type: "rectangle",
      boundElements: [],
    });
    const boundElement = API.createElement({
      type: "text",
      containerId: container.id,
      isDeleted: true,
    });

    expect(container.boundElements).toEqual([]);

    const restoredElements = restore.restoreElements(
      [container, boundElement],
      null,
    );

    expect(restoredElements).toEqual([
      expect.objectContaining({
        id: container.id,
        boundElements: [],
      }),
      expect.objectContaining({
        id: boundElement.id,
        containerId: container.id,
      }),
    ]);
  });

  it("should remove bindings of deleted elements from boundElements when repair is true", () => {
    const container = API.createElement({
      type: "rectangle",
      boundElements: [],
    });
    const boundElement = API.createElement({
      type: "text",
      containerId: container.id,
      isDeleted: true,
    });
    const invisibleBoundElement = API.createElement({
      type: "text",
      containerId: container.id,
      width: 0,
      height: 0,
    });

    const obsoleteBinding = { type: boundElement.type, id: boundElement.id };
    const invisibleBinding = {
      type: invisibleBoundElement.type,
      id: invisibleBoundElement.id,
    };
    expect(container.boundElements).toEqual([]);

    const nonExistentBinding = { type: "text", id: "non-existent" };
    // @ts-ignore
    container.boundElements = [
      obsoleteBinding,
      invisibleBinding,
      nonExistentBinding,
    ];

    let restoredElements = restore.restoreElements(
      [container, invisibleBoundElement, boundElement],
      null,
      { deleteInvisibleElements: true },
    );

    expect(restoredElements).toEqual([
      expect.objectContaining({
        id: container.id,
        boundElements: [obsoleteBinding, invisibleBinding, nonExistentBinding],
      }),
      expect.objectContaining({
        id: invisibleBoundElement.id,
        containerId: container.id,
        isDeleted: true,
      }),
      expect.objectContaining({
        id: boundElement.id,
        containerId: container.id,
      }),
    ]);

    restoredElements = restore.restoreElements(
      [container, invisibleBoundElement, boundElement],
      null,
      { repairBindings: true, deleteInvisibleElements: true },
    );

    expect(restoredElements).toEqual([
      expect.objectContaining({
        id: container.id,
        boundElements: [],
      }),
      expect.objectContaining({
        id: invisibleBoundElement.id,
        containerId: container.id,
        isDeleted: true,
      }),
      expect.objectContaining({
        id: boundElement.id,
        containerId: container.id,
      }),
    ]);
  });

  it("should remove containerId if container not exists when repair is true", () => {
    const boundElement = API.createElement({
      type: "text",
      containerId: "non-existent",
    });
    const boundElementDeleted = API.createElement({
      type: "text",
      containerId: "non-existent",
      isDeleted: true,
    });

    let restoredElements = restore.restoreElements(
      [boundElement, boundElementDeleted],
      null,
    );

    expect(restoredElements).toEqual([
      expect.objectContaining({
        id: boundElement.id,
        containerId: "non-existent",
      }),
      expect.objectContaining({
        id: boundElementDeleted.id,
        containerId: "non-existent",
      }),
    ]);

    restoredElements = restore.restoreElements(
      [boundElement, boundElementDeleted],
      null,
      { repairBindings: true },
    );

    expect(restoredElements).toEqual([
      expect.objectContaining({
        id: boundElement.id,
        containerId: null,
      }),
      expect.objectContaining({
        id: boundElementDeleted.id,
        containerId: null,
      }),
    ]);
  });
});

describe("restoreLibraryItems creation timestamps", () => {
  it.each([1, 2])(
    "accepts v%s input with missing creation metadata",
    (version) => {
      const { created, ...legacyElement } = API.createElement({
        type: "rectangle",
      });
      // models library data persisted before `created` existed; the declared
      // input type is a complete element, restore fills the field at runtime
      const elements = [
        legacyElement,
        API.createElement({ type: "rectangle", created: 123 }),
        API.createElement({ type: "rectangle", created: null }),
      ] as unknown as LibraryItem["elements"];
      const legacyItem: LibraryItem_v1 = elements;
      const currentItem: LibraryItem = {
        id: "library-item",
        status: "unpublished",
        created: 456,
        elements,
      };
      const imported: ImportedDataState = {
        libraryItems: version === 1 ? [legacyItem] : [currentItem],
      };

      const restoredItems: LibraryItems = restore.restoreLibraryItems(
        imported.libraryItems,
        "unpublished",
      );

      expect(restoredItems).toHaveLength(1);
      expect(
        restoredItems[0].elements.map((element) => element.created),
      ).toEqual([null, 123, null]);
      expect(restoredItems[0].elements.map((element) => element.id)).toEqual(
        elements.map((element) => element.id),
      );
      expect(legacyElement).not.toHaveProperty("created");
      if (version === 2) {
        expect(restoredItems[0].created).toBe(456);
      }
    },
  );
});

describe("Wave 10 #100: invisible element sanitization and binding/frame repair symmetry", () => {
  it("runs isInvisiblySmallElement on migrated elements without crashing on missing points, soft-deletes NaN-to-0 zombies, and avoids bumping already-deleted tombstones", () => {
    const missingPointsLine = {
      ...API.createElement({
        type: "line",
        id: "r100-missing-pts-line",
        x: 0,
        y: 0,
        width: 100,
        height: 40,
      }),
      points: undefined,
    } as unknown as ExcalidrawElement;

    const stringPointsLine = {
      ...API.createElement({
        type: "line",
        id: "r100-str-pts-line",
        x: 0,
        y: 0,
        width: 0,
        height: 0,
      }),
      points: "not-an-array",
    } as unknown as ExcalidrawElement;

    const nullPointsFreedraw = {
      ...API.createElement({
        type: "freedraw",
        id: "r100-null-pts-fd",
        x: 0,
        y: 0,
        width: 10,
        height: 10,
      }),
      points: null,
    } as unknown as ExcalidrawElement;

    const nanRect = {
      ...API.createElement({
        type: "rectangle",
        id: "r100-nan-rect",
        x: 10,
        y: 20,
        width: 100,
        height: 80,
      }),
      width: Number.NaN,
      height: Number.NaN,
    } as ExcalidrawElement;

    const nanArrow = {
      ...API.createElement({
        type: "arrow",
        id: "r100-nan-arrow",
        x: 10,
        y: 20,
        width: Number.NaN,
        height: Number.NaN,
      }),
      points: [
        [0, 0],
        [Number.NaN, Number.NaN],
      ],
    } as unknown as ExcalidrawElement;

    const nanFreedraw = {
      ...API.createElement({
        type: "freedraw",
        id: "r100-nan-fd",
        x: 10,
        y: 20,
      }),
      points: [
        [0, 0],
        [Number.NaN, Number.NaN],
      ],
    } as unknown as ExcalidrawElement;

    const deletedZeroTombstone = {
      ...API.createElement({
        type: "rectangle",
        id: "r100-deleted-zero",
        x: 0,
        y: 0,
        width: 0,
        height: 0,
        isDeleted: true,
        index: "a6" as FractionalIndex,
      }),
      version: 5,
      versionNonce: 12345,
    };

    const existingLocalElements = [
      {
        ...deletedZeroTombstone,
        version: 10,
        versionNonce: 99999,
      },
    ];

    const restored = restore.restoreElements(
      [
        missingPointsLine,
        stringPointsLine,
        nullPointsFreedraw,
        nanRect,
        nanArrow,
        nanFreedraw,
        deletedZeroTombstone,
      ],
      existingLocalElements,
      { deleteInvisibleElements: true },
    );

    const byId = new Map(restored.map((el) => [el.id, el]));

    // Missing/non-array points did not crash restoreElements
    const rMissingLine = byId.get(
      "r100-missing-pts-line",
    ) as ExcalidrawLinearElement;
    expect(rMissingLine).toBeDefined();
    expect(rMissingLine.isDeleted).toBe(false);
    expect(rMissingLine.points).toEqual([pointFrom(0, 0), pointFrom(100, 40)]);

    expect(byId.get("r100-str-pts-line")).toBeDefined();
    expect(byId.get("r100-null-pts-fd")?.isDeleted).toBe(true);

    // NaN-corrupted 0x0 rectangle, degenerate NaN arrow, and 1-point freedraw are soft-deleted
    expect(byId.get("r100-nan-rect")?.isDeleted).toBe(true);
    expect(byId.get("r100-nan-arrow")?.isDeleted).toBe(true);
    expect(byId.get("r100-nan-fd")?.isDeleted).toBe(true);

    // Already-deleted 0x0 tombstone does NOT get its version bumped on restore
    const rTombstone = byId.get("r100-deleted-zero")!;
    expect(rTombstone.isDeleted).toBe(true);
    expect(rTombstone.version).toBe(5);
    expect(rTombstone.versionNonce).toBe(12345);
  });

  it("repairs bound text on null/corrupted boundElements (including locked & arrow containers) and enforces non-self, bindable-container, and 1:1 live text invariants", () => {
    // 1. Unlocked rect, locked rect, and arrow with boundElements: null (plus corrupted non-array boundElements)
    const unlockedRect = API.createElement({
      type: "rectangle",
      id: "r100-unlocked-rect",
      boundElements: null,
    });
    const unlockedLabel = API.createElement({
      type: "text",
      id: "r100-unlocked-lbl",
      text: "Unlocked",
      containerId: unlockedRect.id,
    });

    const lockedRect = API.createElement({
      type: "rectangle",
      id: "r100-locked-rect",
      locked: true,
      boundElements: null,
    });
    const lockedLabel = API.createElement({
      type: "text",
      id: "r100-locked-lbl",
      text: "Locked",
      locked: true,
      containerId: lockedRect.id,
    });

    const arrowContainer = API.createElement({
      type: "arrow",
      id: "r100-arrow-ctr",
      boundElements: null,
    });
    const arrowLabel = API.createElement({
      type: "text",
      id: "r100-arrow-lbl",
      text: "Arrow Label",
      containerId: arrowContainer.id,
    });

    const corruptBoundRect = {
      ...API.createElement({
        type: "rectangle",
        id: "r100-corrupt-be-rect",
      }),
      boundElements: "",
    } as unknown as ExcalidrawElement;
    const corruptBoundLabel = API.createElement({
      type: "text",
      id: "r100-corrupt-be-lbl",
      text: "Corrupt BE",
      containerId: corruptBoundRect.id,
    });

    // 2. Self-bound text -> must detach
    const selfBoundText = API.createElement({
      type: "text",
      id: "r100-self-text",
      text: "Self",
      containerId: "r100-self-text",
    });

    // 3. Text bound to non-text-bindable containers (image, frame, text) -> must detach & strip stale container entries
    const imgContainer = API.createElement({
      type: "image",
      id: "r100-img-ctr",
      boundElements: [{ type: "text", id: "r100-img-lbl" }],
    });
    const imgLabel = API.createElement({
      type: "text",
      id: "r100-img-lbl",
      text: "Bad Image Label",
      containerId: imgContainer.id,
    });

    const frameContainer = API.createElement({
      type: "frame",
      id: "r100-frame-ctr",
      boundElements: [{ type: "text", id: "r100-frame-lbl" }],
    });
    const frameLabel = API.createElement({
      type: "text",
      id: "r100-frame-lbl",
      text: "Bad Frame Label",
      containerId: frameContainer.id,
    });

    const textContainer = API.createElement({
      type: "text",
      id: "r100-text-ctr",
      text: "Host",
      boundElements: [{ type: "text", id: "r100-text-lbl" }],
    });
    const textLabel = API.createElement({
      type: "text",
      id: "r100-text-lbl",
      text: "Bad Text Label",
      containerId: textContainer.id,
    });

    // 4. Duplicate live texts claiming the same container (both null boundElements & container-listed winner)
    const dupRectA = API.createElement({
      type: "rectangle",
      id: "r100-dup-rect-a",
      boundElements: null,
    });
    const dupTextA1 = API.createElement({
      type: "text",
      id: "r100-dup-a1",
      text: "First",
      containerId: dupRectA.id,
    });
    const dupTextA2 = API.createElement({
      type: "text",
      id: "r100-dup-a2",
      text: "Second",
      containerId: dupRectA.id,
    });

    const dupRectB = API.createElement({
      type: "rectangle",
      id: "r100-dup-rect-b",
      boundElements: [{ type: "text", id: "r100-dup-b2" }],
    });
    const dupTextB1 = API.createElement({
      type: "text",
      id: "r100-dup-b1",
      text: "Rogue First",
      containerId: dupRectB.id,
    });
    const dupTextB2 = API.createElement({
      type: "text",
      id: "r100-dup-b2",
      text: "Listed Winner",
      containerId: dupRectB.id,
    });

    // 5. Stale boundElements pointing to mismatched element types or unbound arrows
    const staleRect = API.createElement({
      type: "rectangle",
      id: "r100-stale-rect",
      boundElements: [
        { type: "text", id: unlockedRect.id },
        { type: "arrow", id: unlockedRect.id },
        { type: "arrow", id: "r100-unbound-arrow" },
      ],
    });
    const unboundArrow = API.createElement({
      type: "arrow",
      id: "r100-unbound-arrow",
      startBinding: null,
      endBinding: null,
    });

    // 6. Wrong-type duplicate entry must not shadow a valid subsequent binding entry
    const dupTypeRect = API.createElement({
      type: "rectangle",
      id: "r100-duptype-rect",
      boundElements: [
        { type: "arrow", id: "r100-duptype-lbl" },
        { type: "text", id: "r100-duptype-lbl" },
      ],
    });
    const dupTypeLabel = API.createElement({
      type: "text",
      id: "r100-duptype-lbl",
      text: "Recovered",
      containerId: null,
    });

    // 7. Soft-deleted bound text retains valid containerId but clears corrupt boundElements
    const deletedBoundRect = API.createElement({
      type: "rectangle",
      id: "r100-delbound-rect",
      boundElements: [{ type: "text", id: "r100-delbound-lbl" }],
    });
    const deletedBoundLabel = API.createElement({
      type: "text",
      id: "r100-delbound-lbl",
      text: "Deleted Label",
      isDeleted: true,
      containerId: deletedBoundRect.id,
      boundElements: [{ type: "arrow", id: unboundArrow.id }],
    });

    const restored = restore.restoreElements(
      [
        unlockedRect,
        unlockedLabel,
        lockedRect,
        lockedLabel,
        arrowContainer,
        arrowLabel,
        corruptBoundRect,
        corruptBoundLabel,
        selfBoundText,
        imgContainer,
        imgLabel,
        frameContainer,
        frameLabel,
        textContainer,
        textLabel,
        dupRectA,
        dupTextA1,
        dupTextA2,
        dupTextB1,
        dupRectB,
        dupTextB2,
        staleRect,
        unboundArrow,
        dupTypeRect,
        dupTypeLabel,
        deletedBoundRect,
        deletedBoundLabel,
      ],
      null,
      { repairBindings: true },
    );

    const byId = new Map(restored.map((el) => [el.id, el]));

    // Valid containers (unlocked, locked, arrow, corrupted-BE) all backfill boundElements
    expect(byId.get(unlockedRect.id)?.boundElements).toEqual([
      { type: "text", id: unlockedLabel.id },
    ]);
    expect(
      (byId.get(unlockedLabel.id) as ExcalidrawTextElement).containerId,
    ).toBe(unlockedRect.id);

    expect(byId.get(lockedRect.id)?.boundElements).toEqual([
      { type: "text", id: lockedLabel.id },
    ]);
    expect(
      (byId.get(lockedLabel.id) as ExcalidrawTextElement).containerId,
    ).toBe(lockedRect.id);

    expect(byId.get(arrowContainer.id)?.boundElements).toEqual([
      { type: "text", id: arrowLabel.id },
    ]);
    expect((byId.get(arrowLabel.id) as ExcalidrawTextElement).containerId).toBe(
      arrowContainer.id,
    );

    expect(byId.get(corruptBoundRect.id)?.boundElements).toEqual([
      { type: "text", id: corruptBoundLabel.id },
    ]);
    expect(
      (byId.get(corruptBoundLabel.id) as ExcalidrawTextElement).containerId,
    ).toBe(corruptBoundRect.id);

    // Self-bound & non-bindable containers detached
    expect(
      (byId.get(selfBoundText.id) as ExcalidrawTextElement).containerId,
    ).toBeNull();
    expect(
      (byId.get(imgLabel.id) as ExcalidrawTextElement).containerId,
    ).toBeNull();
    expect(byId.get(imgContainer.id)?.boundElements).toEqual([]);
    expect(
      (byId.get(frameLabel.id) as ExcalidrawTextElement).containerId,
    ).toBeNull();
    expect(byId.get(frameContainer.id)?.boundElements).toEqual([]);
    expect(
      (byId.get(textLabel.id) as ExcalidrawTextElement).containerId,
    ).toBeNull();
    expect(byId.get(textContainer.id)?.boundElements).toEqual([]);

    // Strictly 1:1 live bound text per container
    expect(byId.get(dupRectA.id)?.boundElements).toEqual([
      { type: "text", id: dupTextA1.id },
    ]);
    expect((byId.get(dupTextA1.id) as ExcalidrawTextElement).containerId).toBe(
      dupRectA.id,
    );
    expect(
      (byId.get(dupTextA2.id) as ExcalidrawTextElement).containerId,
    ).toBeNull();

    expect(byId.get(dupRectB.id)?.boundElements).toEqual([
      { type: "text", id: dupTextB2.id },
    ]);
    expect(
      (byId.get(dupTextB1.id) as ExcalidrawTextElement).containerId,
    ).toBeNull();
    expect((byId.get(dupTextB2.id) as ExcalidrawTextElement).containerId).toBe(
      dupRectB.id,
    );

    // Stale mismatched & unbound arrow entries stripped
    expect(byId.get(staleRect.id)?.boundElements).toEqual([]);

    // Wrong-type duplicate entry did not shadow valid text binding
    expect(byId.get(dupTypeRect.id)?.boundElements).toEqual([
      { type: "text", id: dupTypeLabel.id },
    ]);
    expect(
      (byId.get(dupTypeLabel.id) as ExcalidrawTextElement).containerId,
    ).toBe(dupTypeRect.id);

    // Soft-deleted bound text preserves valid containerId while stripping stale boundElements
    expect(byId.get(deletedBoundRect.id)?.boundElements).toEqual([]);
    const restoredDeletedBoundLabel = byId.get(
      deletedBoundLabel.id,
    ) as ExcalidrawTextElement;
    expect(restoredDeletedBoundLabel.containerId).toBe(deletedBoundRect.id);
    expect(restoredDeletedBoundLabel.boundElements).toEqual([]);

    expect(() =>
      validateFractionalIndices(restored, {
        shouldThrow: true,
        includeBoundTextValidation: true,
      }),
    ).not.toThrow();
  });

  it("repairs invalid frame membership and enforces arrow binding target/symmetry invariants", () => {
    // 1. Frame membership: non-frame target, self-frame, nested frame-in-frame vs valid frame & magicframe children
    const notAFrame = API.createElement({
      type: "rectangle",
      id: "r100-not-frame",
    });
    const badFrameChild = API.createElement({
      type: "rectangle",
      id: "r100-bad-frame-child",
      frameId: notAFrame.id,
    });
    const selfFrame = API.createElement({
      type: "frame",
      id: "r100-self-frame",
      frameId: "r100-self-frame",
    });
    const outerFrame = API.createElement({
      type: "frame",
      id: "r100-outer-frame",
    });
    const nestedFrame = API.createElement({
      type: "frame",
      id: "r100-nested-frame",
      frameId: outerFrame.id,
    });
    const validFrameChild = API.createElement({
      type: "rectangle",
      id: "r100-valid-child",
      frameId: outerFrame.id,
    });
    const magicFrame = API.createElement({
      type: "magicframe",
      id: "r100-magic-frame",
    });
    const validMagicChild = API.createElement({
      type: "rectangle",
      id: "r100-magic-child",
      frameId: magicFrame.id,
    });

    // 2. Arrow bindings: self-bound, non-bindable targets (line, bound text), and valid targets needing backfill
    const lineTarget = API.createElement({
      type: "line",
      id: "r100-line-target",
    });
    const hostRect = API.createElement({
      type: "rectangle",
      id: "r100-host-rect",
      boundElements: [{ type: "text", id: "r100-bound-txt" }],
    });
    const boundTxtTarget = API.createElement({
      type: "text",
      id: "r100-bound-txt",
      text: "Bound",
      containerId: hostRect.id,
    });
    const badArrow = API.createElement({
      type: "arrow",
      id: "r100-bad-arrow",
      startBinding: {
        elementId: "r100-bad-arrow",
        fixedPoint: [0.5, 0.5],
        mode: "orbit",
      },
      endBinding: {
        elementId: lineTarget.id,
        fixedPoint: [0.5, 0.5],
        mode: "orbit",
      },
    });
    const arrowToBoundText = API.createElement({
      type: "arrow",
      id: "r100-arrow-to-bt",
      startBinding: {
        elementId: boundTxtTarget.id,
        fixedPoint: [0.5, 0.5],
        mode: "orbit",
      },
    });

    // Valid targets with boundElements: null (unlocked shape, locked shape, freestanding text, self-loop shape)
    const startTarget = API.createElement({
      type: "rectangle",
      id: "r100-start-target",
      boundElements: null,
    });
    const lockedEndTarget = API.createElement({
      type: "rectangle",
      id: "r100-locked-end-target",
      locked: true,
      boundElements: null,
    });
    const validArrow = API.createElement({
      type: "arrow",
      id: "r100-valid-arrow",
      startBinding: {
        elementId: startTarget.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      },
      endBinding: {
        elementId: lockedEndTarget.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      },
    });

    const freeTextTarget = API.createElement({
      type: "text",
      id: "r100-free-text-target",
      text: "Endpoint",
      containerId: null,
      boundElements: null,
    });
    const loopShape = API.createElement({
      type: "rectangle",
      id: "r100-loop-shape",
      boundElements: null,
    });
    const arrowToFreeText = API.createElement({
      type: "arrow",
      id: "r100-arrow-free-txt",
      startBinding: {
        elementId: freeTextTarget.id,
        fixedPoint: [0.5, 0.5],
        mode: "orbit",
      },
    });
    const loopArrow = API.createElement({
      type: "arrow",
      id: "r100-loop-arrow",
      startBinding: {
        elementId: loopShape.id,
        fixedPoint: [0, 0.5],
        mode: "orbit",
      },
      endBinding: {
        elementId: loopShape.id,
        fixedPoint: [1, 0.5],
        mode: "orbit",
      },
    });

    const restored = restore.restoreElements(
      [
        notAFrame,
        badFrameChild,
        selfFrame,
        outerFrame,
        nestedFrame,
        validFrameChild,
        magicFrame,
        validMagicChild,
        lineTarget,
        hostRect,
        boundTxtTarget,
        badArrow,
        arrowToBoundText,
        validArrow,
        startTarget,
        lockedEndTarget,
        arrowToFreeText,
        freeTextTarget,
        loopArrow,
        loopShape,
      ],
      null,
      { repairBindings: true },
    );

    const byId = new Map(restored.map((el) => [el.id, el]));

    // Frame repairs
    expect(byId.get(badFrameChild.id)?.frameId).toBeNull();
    expect(byId.get(selfFrame.id)?.frameId).toBeNull();
    expect(byId.get(nestedFrame.id)?.frameId).toBeNull();
    expect(byId.get(validFrameChild.id)?.frameId).toBe(outerFrame.id);
    expect(byId.get(validMagicChild.id)?.frameId).toBe(magicFrame.id);

    // Invalid arrow bindings cleared
    const rBadArrow = byId.get(badArrow.id) as ExcalidrawArrowElement;
    expect(rBadArrow.startBinding).toBeNull();
    expect(rBadArrow.endBinding).toBeNull();
    expect(
      (byId.get(arrowToBoundText.id) as ExcalidrawArrowElement).startBinding,
    ).toBeNull();

    // Valid arrow bindings preserved & backfilled symmetrically (no duplicate on loop shape)
    const rValidArrow = byId.get(validArrow.id) as ExcalidrawArrowElement;
    expect(rValidArrow.startBinding?.elementId).toBe(startTarget.id);
    expect(rValidArrow.endBinding?.elementId).toBe(lockedEndTarget.id);
    expect(byId.get(startTarget.id)?.boundElements).toEqual([
      { type: "arrow", id: validArrow.id },
    ]);
    expect(byId.get(lockedEndTarget.id)?.boundElements).toEqual([
      { type: "arrow", id: validArrow.id },
    ]);

    expect(
      (byId.get(arrowToFreeText.id) as ExcalidrawArrowElement).startBinding
        ?.elementId,
    ).toBe(freeTextTarget.id);
    expect(byId.get(freeTextTarget.id)?.boundElements).toEqual([
      { type: "arrow", id: arrowToFreeText.id },
    ]);

    expect(byId.get(loopShape.id)?.boundElements).toEqual([
      { type: "arrow", id: loopArrow.id },
    ]);
  });
});

describe("Wave 12 #113: malformed payload hardening in restoreElements, restoreAppState, and restoreLibraryItems", () => {
  it("restoreElements safely skips null, primitive, array, missing-type, and non-array inputs while preserving valid elements", () => {
    const validRect = API.createElement({
      type: "rectangle",
      id: "r113-valid-rect",
      x: 10,
      y: 20,
      width: 100,
      height: 80,
    });
    const corruptSubfieldsText = {
      ...API.createElement({
        type: "text",
        id: "r113-corrupt-text",
        text: "hello",
      }),
      groupIds: "not-an-array",
      link: 12345,
      font: null,
    };

    expect(
      restore.restoreElements(
        "not-an-array" as unknown as readonly ExcalidrawElement[],
        null,
      ),
    ).toEqual([]);
    expect(
      restore.restoreElements(
        {} as unknown as readonly ExcalidrawElement[],
        null,
      ),
    ).toEqual([]);

    const mixed = [
      null,
      undefined,
      42,
      "bad",
      [],
      {},
      { type: 123 },
      validRect,
      corruptSubfieldsText,
    ] as unknown as readonly ExcalidrawElement[];

    const restored = restore.restoreElements(mixed, null, {
      repairBindings: true,
      deleteInvisibleElements: true,
    });

    expect(restored.map((el) => el.id)).toEqual([
      "r113-valid-rect",
      "r113-corrupt-text",
    ]);
    expect(restored[1].groupIds).toEqual([]);
    expect(restored[1].link).toBeNull();
  });

  it("restoreAppState guards against non-object appState and corrupt nested/primitive fields", () => {
    const defaults = getDefaultAppState();

    // Non-object top-level appState inputs must not throw
    for (const badAppState of [42, "bad", true, []]) {
      const restored = restore.restoreAppState(
        badAppState as unknown as ImportedDataState["appState"],
        null,
      );
      expect(restored.activeTool.type).toBe("selection");
      expect(restored.zoom.value).toBe(defaults.zoom.value);
    }

    // Corrupt subfields fall back cleanly to valid defaults
    const restored = restore.restoreAppState(
      {
        activeTool: null,
        zoom: { value: Number.NaN },
        frameRendering: "bad",
        selectedElementIds: null,
        previousSelectedElementIds: [],
        hoveredElementIds: 123,
        selectedGroupIds: "bad",
        lockedMultiSelections: [],
        preferredSelectionTool: null,
        stats: "bad",
        collaborators: {},
        originSnapOffset: { x: Number.NaN, y: Number.POSITIVE_INFINITY },
        snapLines: "bad",
        editingGroupId: [],
        openSidebar: {},
        scrollX: Number.NaN,
        scrollY: Number.POSITIVE_INFINITY,
        exportScale: -2,
        colorTopPicks: "bad",
      } as unknown as ImportedDataState["appState"],
      null,
    );

    expect(restored.activeTool.type).toBe("selection");
    expect(restored.activeTool.locked).toBe(false);
    expect(restored.zoom.value).toBe(defaults.zoom.value);
    expect(restored.frameRendering).toEqual(defaults.frameRendering);
    expect(restored.selectedElementIds).toEqual({});
    expect(restored.previousSelectedElementIds).toEqual({});
    expect(restored.hoveredElementIds).toEqual({});
    expect(restored.selectedGroupIds).toEqual({});
    expect(restored.lockedMultiSelections).toEqual({});
    expect(restored.preferredSelectionTool).toEqual(
      defaults.preferredSelectionTool,
    );
    expect(restored.stats).toEqual(defaults.stats);
    expect(restored.collaborators).toBeInstanceOf(Map);
    expect(restored.originSnapOffset).toEqual({ x: 0, y: 0 });
    expect(restored.snapLines).toEqual([]);
    expect(restored.editingGroupId).toBeNull();
    expect(restored.openSidebar).toBeNull();
    expect(restored.scrollX).toBe(defaults.scrollX);
    expect(restored.scrollY).toBe(defaults.scrollY);
    expect(restored.exportScale).toBe(defaults.exportScale);
    expect(restored.colorTopPicks).toEqual(defaults.colorTopPicks);

    // Prototype-key activeTool.type and invalid custom activeTool fall back to selection
    const protoTool = restore.restoreAppState(
      {
        activeTool: { type: "toString", locked: "yes" },
        zoom: { value: Number.POSITIVE_INFINITY },
      } as unknown as ImportedDataState["appState"],
      null,
    );
    expect(protoTool.activeTool.type).toBe("selection");
    expect(protoTool.activeTool.locked).toBe(false);
    expect(protoTool.zoom.value).toBe(defaults.zoom.value);

    const badCustomTool = restore.restoreAppState(
      {
        activeTool: { type: "custom", customType: null },
      } as unknown as ImportedDataState["appState"],
      null,
    );
    expect(badCustomTool.activeTool.type).toBe("selection");
  });

  it("restoreLibraryItems returns [] for non-array input and skips corrupt v1/v2 entries", () => {
    expect(
      restore.restoreLibraryItems(
        null as unknown as ImportedDataState["libraryItems"],
        "unpublished",
      ),
    ).toEqual([]);
    expect(
      restore.restoreLibraryItems(
        "not-an-array" as unknown as ImportedDataState["libraryItems"],
        "unpublished",
      ),
    ).toEqual([]);
    expect(
      restore.restoreLibraryItems(
        {} as unknown as ImportedDataState["libraryItems"],
        "unpublished",
      ),
    ).toEqual([]);

    const rectV1 = API.createElement({ type: "rectangle", id: "lib-v1-rect" });
    const rectV2 = API.createElement({ type: "rectangle", id: "lib-v2-rect" });

    const restored = restore.restoreLibraryItems(
      [
        null,
        undefined,
        42,
        "bad",
        {},
        { elements: "bad" },
        { elements: null },
        [null, rectV1],
        {
          id: 999,
          status: "corrupt",
          created: Number.NaN,
          elements: [null, rectV2],
        },
      ] as unknown as ImportedDataState["libraryItems"],
      "unpublished",
    );

    expect(restored).toHaveLength(2);
    expect(restored[0].elements.map((el) => el.id)).toEqual(["lib-v1-rect"]);
    expect(restored[1].elements.map((el) => el.id)).toEqual(["lib-v2-rect"]);
    expect(typeof restored[1].id).toBe("string");
    expect(restored[1].status).toBe("unpublished");
    expect(Number.isFinite(restored[1].created)).toBe(true);
  });

  it("avoids eager targetElementsMap, getNormalizedDimensions, and normalized-arrow clones while preserving exact legacy stripping, immutability, and key order (#144)", () => {
    const rect = {
      ...API.createElement({
        type: "rectangle",
        id: "r-144",
        x: 10,
        y: 20,
        width: 100,
        height: 60,
      }),
      customData: { tag: "keep" },
    };
    const negRect = {
      ...API.createElement({
        type: "rectangle",
        id: "r-neg-144",
        x: 50,
        y: 80,
        width: -30,
        height: -40,
      }),
      width: -30,
      height: -40,
    };
    const textWithLegacy = {
      ...API.createElement({
        type: "text",
        id: "t-144",
        x: 0,
        y: 0,
        text: "hello",
      }),
      rawText: "legacy-raw",
      strokeSharpness: "round",
      boundElementIds: ["a-144"],
    } as unknown as ExcalidrawTextElement & {
      rawText?: string;
      strokeSharpness?: string;
      boundElementIds?: string[];
    };
    const arrowNormalized = API.createElement({
      type: "arrow",
      id: "a-144",
      x: 15,
      y: 25,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(80, 40)],
      startBinding: {
        elementId: "r-144",
        mode: "orbit",
        fixedPoint: [0.5, 0.5],
      },
      endBinding: null,
    });
    const arrowUnnormalized = {
      ...API.createElement({
        type: "arrow",
        id: "a-unnorm-144",
        x: 15,
        y: 25,
        points: [pointFrom<LocalPoint>(5, 10), pointFrom<LocalPoint>(85, 50)],
      }),
      points: [pointFrom<LocalPoint>(5, 10), pointFrom<LocalPoint>(85, 50)],
      moveMidPointsWithElement: true,
    } as unknown as ExcalidrawArrowElement & {
      moveMidPointsWithElement?: boolean;
    };
    const sparsePressures: number[] = [];
    sparsePressures[0] = 0.25;
    sparsePressures[2] = 0.75;
    const freedraw = {
      ...API.createElement({
        type: "freedraw",
        id: "fd-144",
        x: 5,
        y: 5,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(10, 10),
          pointFrom<LocalPoint>(20, 5),
        ],
      }),
      pressures: sparsePressures,
    };

    // 1. Modern export-style restoreElements (no legacy v1 bindings, no repairBindings):
    //    must NOT build targetElementsMap via arrayToMap, must NOT call getNormalizedDimensions,
    //    and must NOT call getNormalizeElementPointsAndCoords for already-[0,0] arrows.
    const arrayToMapSpy = vi.spyOn(commonModule, "arrayToMap");
    const normDimSpy = vi.spyOn(sizeHelpers, "getNormalizedDimensions");
    const normPtsSpy = vi.spyOn(
      LinearElementEditor,
      "getNormalizeElementPointsAndCoords",
    );
    try {
      const modernRestored = restore.restoreElements(
        [rect, negRect, textWithLegacy, arrowNormalized, freedraw],
        null,
        { deleteInvisibleElements: true },
      );
      expect(arrayToMapSpy).toHaveBeenCalledTimes(0);
      expect(normDimSpy).toHaveBeenCalledTimes(0);
      expect(normPtsSpy).toHaveBeenCalledTimes(0);

      // Input immutability preserved (rawText / legacy props untouched on input, stripped on output)
      expect(textWithLegacy.rawText).toBe("legacy-raw");
      expect(textWithLegacy.strokeSharpness).toBe("round");
      expect(textWithLegacy.boundElementIds).toEqual(["a-144"]);

      const restoredNeg = modernRestored.find((el) => el.id === "r-neg-144")!;
      expect({
        x: restoredNeg.x,
        y: restoredNeg.y,
        width: restoredNeg.width,
        height: restoredNeg.height,
      }).toEqual({ x: 20, y: 40, width: 30, height: 40 });

      const restoredText = modernRestored.find(
        (el) => el.id === "t-144",
      ) as Record<string, unknown>;
      expect("rawText" in restoredText).toBe(false);
      expect("strokeSharpness" in restoredText).toBe(false);
      expect("boundElementIds" in restoredText).toBe(false);
      expect(restoredText.boundElements).toEqual([
        { type: "arrow", id: "a-144" },
      ]);

      const restoredRect = modernRestored.find((el) => el.id === "r-144")!;
      expect(restoredRect.customData).toEqual({ tag: "keep" });
      expect(restoredRect.groupIds).not.toBe(rect.groupIds);
      // Key order parity: minimal input produces exact canonical key insertion order
      const minimalRestored = restore.restoreElements(
        [
          {
            id: "min-144",
            type: "rectangle",
          } as unknown as ExcalidrawElement,
        ],
        null,
      )[0];
      expect("customData" in minimalRestored).toBe(false);
      expect(Object.keys(minimalRestored)).toEqual([
        "id",
        "type",
        "version",
        "versionNonce",
        "index",
        "isDeleted",
        "fillStyle",
        "strokeWidth",
        "strokeStyle",
        "roughness",
        "opacity",
        "angle",
        "x",
        "y",
        "strokeColor",
        "backgroundColor",
        "width",
        "height",
        "seed",
        "groupIds",
        "frameId",
        "roundness",
        "boundElements",
        "updated",
        "created",
        "link",
        "locked",
      ]);

      const restoredFd = modernRestored.find(
        (el) => el.id === "fd-144",
      ) as ExcalidrawFreeDrawElement;
      expect(restoredFd.pressures).toEqual([0.25, 0.75]);

      // 2. Unnormalized arrow still calls getNormalizeElementPointsAndCoords & strips moveMidPointsWithElement
      const unnormRestored = restore.restoreElements([arrowUnnormalized], null);
      expect(normPtsSpy).toHaveBeenCalledTimes(1);
      const restoredUnnormArrow = unnormRestored[0] as ExcalidrawArrowElement &
        Record<string, unknown>;
      expect(restoredUnnormArrow.x).toBe(20);
      expect(restoredUnnormArrow.y).toBe(35);
      expect(restoredUnnormArrow.points).toEqual([
        [0, 0],
        [80, 40],
      ]);
      expect("moveMidPointsWithElement" in restoredUnnormArrow).toBe(false);
      expect(arrowUnnormalized.moveMidPointsWithElement).toBe(true);

      // 3. Legacy v1 arrow (no `mode`) lazily builds targetElementsMap once & migrates binding
      const legacyV1Arrow = {
        ...API.createElement({
          type: "arrow",
          id: "a-v1-144",
          x: 110,
          y: 50,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(60, 0)],
        }),
        startBinding: {
          elementId: "r-144",
          focus: 0,
          gap: 1,
        },
        endBinding: null,
      } as unknown as ExcalidrawArrowElement;
      const v1Restored = restore.restoreElements([rect, legacyV1Arrow], null);
      expect(arrayToMapSpy).toHaveBeenCalledTimes(1);
      const migratedArrow = v1Restored.find(
        (el) => el.id === "a-v1-144",
      ) as ExcalidrawArrowElement;
      expect(migratedArrow.startBinding?.elementId).toBe("r-144");
      expect(migratedArrow.startBinding?.mode).toBeDefined();
    } finally {
      arrayToMapSpy.mockRestore();
      normDimSpy.mockRestore();
      normPtsSpy.mockRestore();
    }
  });

  it("never mutates frozen caller inputs or shares top-level / array references across all element types (#144)", () => {
    const freezeDeepEnough = <T extends ExcalidrawElement>(el: T): T => {
      Object.freeze(el.groupIds);
      if (Array.isArray(el.boundElements)) {
        Object.freeze(el.boundElements);
      }
      if ("points" in el && Array.isArray(el.points)) {
        Object.freeze(el.points);
      }
      if ("pressures" in el && Array.isArray(el.pressures)) {
        Object.freeze(el.pressures);
      }
      return Object.freeze(el);
    };

    const inputs: ExcalidrawElement[] = [
      freezeDeepEnough(
        API.createElement({
          type: "rectangle",
          id: "frz-rect",
          groupIds: ["g1"],
          boundElements: [{ id: "frz-arrow", type: "arrow" }],
        }),
      ),
      freezeDeepEnough(API.createElement({ type: "diamond", id: "frz-dia" })),
      freezeDeepEnough(API.createElement({ type: "ellipse", id: "frz-ell" })),
      freezeDeepEnough({
        ...API.createElement({
          type: "text",
          id: "frz-txt",
          text: "Frozen",
        }),
        rawText: "legacy-raw-frozen",
        font: "20px Virgil",
      } as unknown as ExcalidrawTextElement),
      freezeDeepEnough({
        ...API.createElement({
          type: "text",
          id: "frz-empty-txt",
        }),
        text: "",
      }),
      freezeDeepEnough({
        ...API.createElement({
          type: "freedraw",
          id: "frz-fd",
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(12, 8)],
        }),
        pressures: [0.4, 0.8],
      }),
      freezeDeepEnough(API.createElement({ type: "image", id: "frz-img" })),
      freezeDeepEnough(
        API.createElement({
          type: "line",
          id: "frz-line",
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(40, 20)],
        }),
      ),
      freezeDeepEnough(
        API.createElement({
          type: "arrow",
          id: "frz-arrow",
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(50, 0)],
          startBinding: {
            elementId: "frz-rect",
            mode: "orbit",
            fixedPoint: [0.5, 0.5],
          },
          endBinding: null,
        }),
      ),
      freezeDeepEnough(
        API.createElement({
          type: "arrow",
          id: "frz-elbow",
          elbowed: true,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(30, 0),
            pointFrom<LocalPoint>(30, 30),
            pointFrom<LocalPoint>(60, 30),
          ],
        }),
      ),
      freezeDeepEnough({
        ...API.createElement({
          type: "iframe",
          id: "frz-iframe",
        }),
        link: "https://example.com",
      }),
      freezeDeepEnough({
        ...API.createElement({
          type: "embeddable",
          id: "frz-emb",
        }),
        link: "https://example.com",
      }),
      freezeDeepEnough(
        API.createElement({
          type: "stickynote",
          id: "frz-sticky",
          width: 200,
          height: 200,
        }),
      ),
      freezeDeepEnough(
        API.createElement({
          type: "frame",
          id: "frz-frame",
          width: 300,
          height: 200,
        }),
      ),
      freezeDeepEnough(
        API.createElement({
          type: "magicframe",
          id: "frz-mframe",
          width: 300,
          height: 200,
        }),
      ),
    ];

    const targetMap = new Map(inputs.map((el) => [el.id, el]));
    for (let i = 0; i < inputs.length; i++) {
      const orig = inputs[i] as Exclude<
        ExcalidrawElement,
        ExcalidrawSelectionElement
      >;
      const single = restore.restoreElement(orig, targetMap, null, {
        deleteInvisibleElements: true,
      });
      expect(single).not.toBeNull();
      expect(single).not.toBe(orig);
      expect(single!.groupIds).not.toBe(orig.groupIds);
      if (orig.boundElements !== null) {
        expect(single!.boundElements).not.toBe(orig.boundElements);
      }
      if ("points" in orig && "points" in single!) {
        expect(single!.points).not.toBe(orig.points);
      }
      if ("pressures" in orig && "pressures" in single!) {
        expect(single!.pressures).not.toBe(orig.pressures);
      }
      (single as { x: number }).x += 42;
      expect(orig.x).not.toBe(single!.x);
    }

    const restored = restore.restoreElements(inputs, null, {
      deleteInvisibleElements: true,
      repairBindings: true,
    });
    expect(restored).toHaveLength(inputs.length);

    for (let i = 0; i < inputs.length; i++) {
      const orig = inputs[i];
      const next = restored[i];
      expect(next).not.toBe(orig);
      expect(next.groupIds).not.toBe(orig.groupIds);
      if (orig.boundElements !== null) {
        expect(next.boundElements).not.toBe(orig.boundElements);
      }
      if ("points" in orig && "points" in next) {
        expect(next.points).not.toBe(orig.points);
      }
      if ("pressures" in orig && "pressures" in next) {
        expect(next.pressures).not.toBe(orig.pressures);
      }
      // Mutating restored object must be allowed & isolated from frozen caller input
      (next as { x: number }).x += 99;
      expect(orig.x).not.toBe(next.x);
    }

    const restoredTxt = restored.find((el) => el.id === "frz-txt") as Record<
      string,
      unknown
    >;
    expect("rawText" in restoredTxt).toBe(false);
    expect((inputs[3] as unknown as Record<string, unknown>).rawText).toBe(
      "legacy-raw-frozen",
    );
  });
});
