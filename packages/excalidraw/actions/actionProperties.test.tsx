import { act, fireEvent, queryByTestId, waitFor } from "@testing-library/react";

import {
  ARROW_TYPE,
  COLOR_PALETTE,
  DEFAULT_ELEMENT_BACKGROUND_PICKS,
  FREEDRAW_STROKE_WIDTH,
  FONT_FAMILY,
  ROUNDNESS,
  STROKE_WIDTH,
} from "@excalidraw/common";
import {
  CaptureUpdateAction,
  bindBindingElementToFixedPoint,
  distanceToElement,
  getBindingGap,
  LinearElementEditor,
  redrawTextBoundingBox,
  updateBoundArrow,
  updateBoundElements,
  updateElbowArrowPoints,
} from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";

import type { LocalPoint, GlobalPoint } from "@excalidraw/math";
import type {
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawTextElement,
  FixedPointBinding,
  NonDeleted,
} from "@excalidraw/element/types";

import { Excalidraw } from "../index";
import { API } from "../tests/helpers/api";
import { UI } from "../tests/helpers/ui";
import { GlobalTestState, render } from "../tests/test-utils";

import {
  actionChangeArrowhead,
  actionChangeArrowType,
  actionChangeFontFamily,
  actionChangeFontSize,
  actionChangeRoundness,
  actionChangeStrokeWidth,
} from "./actionProperties";
import { actionTextAutoResize } from "./actionTextAutoResize";

const getTestHook = () =>
  GlobalTestState.renderResult.container.ownerDocument.defaultView!.h;

const getArrowEndGlobal = (
  arrow: ExcalidrawArrowElement,
  end: "start" | "end",
): GlobalPoint => {
  const pt =
    end === "start" ? arrow.points[0] : arrow.points[arrow.points.length - 1];
  return pointFrom<GlobalPoint>(arrow.x + pt[0], arrow.y + pt[1]);
};

describe("element locking", () => {
  beforeEach(async () => {
    await render(<Excalidraw />);
  });

  describe("properties when tool selected", () => {
    it("should show active background top picks", () => {
      UI.clickTool("rectangle");

      const color = DEFAULT_ELEMENT_BACKGROUND_PICKS[1];

      // just in case we change it in the future
      expect(color).not.toBe(COLOR_PALETTE.transparent);

      API.setAppState({
        currentItemBackgroundColor: color,
      });
      const activeColor = queryByTestId(
        document.body,
        `color-top-pick-${color}`,
      );
      expect(activeColor).toHaveClass("active");
    });

    it("should show fill style when background non-transparent", () => {
      UI.clickTool("rectangle");

      const color = DEFAULT_ELEMENT_BACKGROUND_PICKS[1];

      // just in case we change it in the future
      expect(color).not.toBe(COLOR_PALETTE.transparent);

      API.setAppState({
        currentItemBackgroundColor: color,
        currentItemFillStyle: "hachure",
      });
      const hachureFillButton = queryByTestId(document.body, `fill-hachure`);

      expect(hachureFillButton).toHaveClass("active");
      API.setAppState({
        currentItemFillStyle: "solid",
      });
      const solidFillStyle = queryByTestId(document.body, `fill-solid`);
      expect(solidFillStyle).toHaveClass("active");
    });

    it("should not show fill style when background transparent", () => {
      UI.clickTool("rectangle");

      API.setAppState({
        currentItemBackgroundColor: COLOR_PALETTE.transparent,
        currentItemFillStyle: "hachure",
      });
      const hachureFillButton = queryByTestId(document.body, `fill-hachure`);

      expect(hachureFillButton).toBe(null);
    });

    it("should not show fill style for sticky note tool", () => {
      UI.clickTool("stickynote");

      API.setAppState({
        currentItemBackgroundColor: DEFAULT_ELEMENT_BACKGROUND_PICKS[1],
        currentItemFillStyle: "hachure",
      });
      const hachureFillButton = queryByTestId(document.body, `fill-hachure`);

      expect(hachureFillButton).toBe(null);
    });

    it("should show horizontal text align for text tool", () => {
      UI.clickTool("text");

      API.setAppState({
        currentItemTextAlign: "right",
      });

      const centerTextAlign = queryByTestId(document.body, `align-right`);
      expect(centerTextAlign).toBeChecked();
    });
  });

  describe("properties when elements selected", () => {
    it("should show active styles when single element selected", () => {
      const rect = API.createElement({
        type: "rectangle",
        backgroundColor: "red",
        fillStyle: "cross-hatch",
      });
      API.setElements([rect]);
      API.setSelectedElements([rect]);

      const crossHatchButton = queryByTestId(document.body, `fill-cross-hatch`);
      expect(crossHatchButton).toHaveClass("active");
    });

    it("should not show fill style selected element's background is transparent", () => {
      const rect = API.createElement({
        type: "rectangle",
        backgroundColor: COLOR_PALETTE.transparent,
        fillStyle: "cross-hatch",
      });
      API.setElements([rect]);
      API.setSelectedElements([rect]);

      const crossHatchButton = queryByTestId(document.body, `fill-cross-hatch`);
      expect(crossHatchButton).toBe(null);
    });

    it("should not show fill style for selected sticky note", () => {
      const stickyNote = API.createElement({
        type: "stickynote",
        backgroundColor: DEFAULT_ELEMENT_BACKGROUND_PICKS[1],
        fillStyle: "hachure",
      });
      API.setElements([stickyNote]);
      API.setSelectedElements([stickyNote]);

      const hachureFillButton = queryByTestId(document.body, `fill-hachure`);
      expect(hachureFillButton).toBe(null);
    });

    it("should highlight common stroke width of selected elements", () => {
      const rect1 = API.createElement({
        type: "rectangle",
        strokeWidth: STROKE_WIDTH.thin,
      });
      const rect2 = API.createElement({
        type: "rectangle",
        strokeWidth: STROKE_WIDTH.thin,
      });
      API.setElements([rect1, rect2]);
      API.setSelectedElements([rect1, rect2]);

      const thinStrokeWidthButton = queryByTestId(
        document.body,
        `strokeWidth-thin`,
      );
      expect(thinStrokeWidthButton).toBeChecked();
    });

    it("should highlight common stroke width key across freedraw and non-freedraw elements", () => {
      const rect = API.createElement({
        type: "rectangle",
        strokeWidth: STROKE_WIDTH.medium,
      });
      const freedraw = API.createElement({
        type: "freedraw",
        strokeWidth: FREEDRAW_STROKE_WIDTH.medium,
      });
      API.setElements([rect, freedraw]);
      API.setSelectedElements([rect, freedraw]);

      expect(queryByTestId(document.body, `strokeWidth-medium`)).toBeChecked();
    });

    it("should apply stroke width by element type", () => {
      const rect = API.createElement({
        type: "rectangle",
        strokeWidth: STROKE_WIDTH.thin,
      });
      const freedraw = API.createElement({
        type: "freedraw",
        strokeWidth: FREEDRAW_STROKE_WIDTH.thin,
      });
      API.setElements([rect, freedraw]);
      API.setSelectedElements([rect, freedraw]);

      const boldStrokeWidthButton = queryByTestId(
        document.body,
        `strokeWidth-bold`,
      );
      expect(boldStrokeWidthButton).not.toBe(null);
      fireEvent.click(boldStrokeWidthButton!);

      const selectedElements = API.getSelectedElements();
      const selectedRect = selectedElements.find(
        (element) => element.type === "rectangle",
      );
      const selectedFreedraw = selectedElements.find(
        (element) => element.type === "freedraw",
      );

      expect(selectedRect?.strokeWidth).toBe(STROKE_WIDTH.bold);
      expect(selectedFreedraw?.strokeWidth).toBe(FREEDRAW_STROKE_WIDTH.bold);
    });

    it("should create new elements with stroke width by element type", () => {
      API.setAppState({ currentItemStrokeWidthKey: "bold" });

      const rect = API.createElement({ type: "rectangle" });
      const freedraw = API.createElement({ type: "freedraw" });

      expect(rect.strokeWidth).toBe(STROKE_WIDTH.bold);
      expect(freedraw.strokeWidth).toBe(FREEDRAW_STROKE_WIDTH.bold);
    });

    it("should not highlight any stroke width button if no common style", () => {
      const rect1 = API.createElement({
        type: "rectangle",
        strokeWidth: STROKE_WIDTH.thin,
      });
      const rect2 = API.createElement({
        type: "rectangle",
        strokeWidth: STROKE_WIDTH.medium,
      });
      API.setElements([rect1, rect2]);
      API.setSelectedElements([rect1, rect2]);

      expect(queryByTestId(document.body, `strokeWidth-thin`)).not.toBe(null);
      expect(
        queryByTestId(document.body, `strokeWidth-thin`),
      ).not.toBeChecked();
      expect(
        queryByTestId(document.body, `strokeWidth-medium`),
      ).not.toBeChecked();
      expect(
        queryByTestId(document.body, `strokeWidth-bold`),
      ).not.toBeChecked();
    });

    it("should show properties of different element types when selected", () => {
      const rect = API.createElement({
        type: "rectangle",
        strokeWidth: STROKE_WIDTH.medium,
      });
      const text = API.createElement({
        type: "text",
        fontFamily: FONT_FAMILY["Comic Shanns"],
      });
      API.setElements([rect, text]);
      API.setSelectedElements([rect, text]);

      expect(queryByTestId(document.body, `strokeWidth-medium`)).toBeChecked();
      expect(queryByTestId(document.body, `font-family-code`)).toHaveClass(
        "active",
      );
    });
  });

  describe("typography actions bound arrows & undo (#64)", () => {
    it("changeFontSize re-routes simple & elbow arrows on grown containers, freestanding text, and active editingTextElement, and undoes cleanly", () => {
      const h = getTestHook();
      const rect = API.createElement({
        type: "rectangle",
        id: "fs-rect",
        x: 0,
        y: 0,
        width: 80,
        height: 75,
        boundElements: [
          { id: "fs-rect-text", type: "text" },
          { id: "fs-rect-simple", type: "arrow" },
          { id: "fs-rect-elbow", type: "arrow" },
        ],
      });
      const rectText = API.createElement({
        type: "text",
        id: "fs-rect-text",
        x: 10,
        y: 10,
        width: 60,
        height: 60,
        text: "One Two Three Four",
        fontSize: 12,
        containerId: "fs-rect",
      });
      const rectSimple = API.createElement({
        type: "arrow",
        id: "fs-rect-simple",
        x: 40,
        y: 81,
        width: 0,
        height: 150,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 150)],
        startBinding: {
          elementId: "fs-rect",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });
      const rectElbow = API.createElement({
        type: "arrow",
        id: "fs-rect-elbow",
        elbowed: true,
        x: 40,
        y: 81,
        width: 120,
        height: 150,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 150)],
        startBinding: {
          elementId: "fs-rect",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });

      const freeText = API.createElement({
        type: "text",
        id: "fs-free-text",
        x: 300,
        y: 0,
        width: 50,
        height: 30,
        text: "Hello\nWorld",
        fontSize: 12,
        boundElements: [
          { id: "fs-free-simple", type: "arrow" },
          { id: "fs-free-elbow", type: "arrow" },
        ],
      });
      const freeSimple = API.createElement({
        type: "arrow",
        id: "fs-free-simple",
        x: 325,
        y: 36,
        width: 0,
        height: 150,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 150)],
        startBinding: {
          elementId: "fs-free-text",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });
      const freeElbow = API.createElement({
        type: "arrow",
        id: "fs-free-elbow",
        elbowed: true,
        x: 325,
        y: 36,
        width: 120,
        height: 150,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 150)],
        startBinding: {
          elementId: "fs-free-text",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });

      API.setElements([
        rect,
        rectText,
        rectSimple,
        rectElbow,
        freeText,
        freeSimple,
        freeElbow,
      ]);
      act(() => {
        redrawTextBoundingBox(
          h.app.scene.getNonDeletedElement(
            "fs-rect-text",
          ) as ExcalidrawTextElement,
          h.app.scene.getNonDeletedElement("fs-rect"),
          h.app.scene,
          h.app.renderEnvironment,
        );
        redrawTextBoundingBox(
          h.app.scene.getNonDeletedElement(
            "fs-free-text",
          ) as ExcalidrawTextElement,
          null,
          h.app.scene,
          h.app.renderEnvironment,
        );
        updateBoundElements(
          h.app.scene.getNonDeletedElement("fs-rect")!,
          h.app.scene,
        );
        updateBoundElements(
          h.app.scene.getNonDeletedElement("fs-free-text")!,
          h.app.scene,
        );
        h.app.store.scheduleCapture();
        h.app.setState({});
      });

      const preRectRef = h.app.scene.getNonDeletedElement(
        "fs-rect",
      ) as ExcalidrawBindableElement;
      const initialRectHeight = preRectRef.height;
      const initialFreeHeight =
        h.app.scene.getNonDeletedElement("fs-free-text")!.height;

      // 1a: Selected container + freestanding text
      API.setSelectedElements([
        h.app.scene.getNonDeletedElement("fs-rect")!,
        h.app.scene.getNonDeletedElement("fs-free-text")!,
      ]);

      let replaceCalled = false;
      let triggerCallsBeforeReplace = 0;
      const replaceSpy = vi
        .spyOn(h.app.scene, "replaceAllElements")
        .mockImplementation(function (this: typeof h.app.scene, nextElements) {
          replaceCalled = true;
          return Object.getPrototypeOf(h.app.scene).replaceAllElements.call(
            this,
            nextElements,
          );
        });
      const triggerSpy = vi
        .spyOn(h.app.scene, "triggerUpdate")
        .mockImplementation(function (this: typeof h.app.scene) {
          if (!replaceCalled) {
            triggerCallsBeforeReplace++;
          }
          return Object.getPrototypeOf(h.app.scene).triggerUpdate.call(this);
        });

      try {
        act(() => {
          h.app.actionManager.executeAction(actionChangeFontSize, "api", 36);
        });
      } finally {
        replaceSpy.mockRestore();
        triggerSpy.mockRestore();
      }

      expect(triggerCallsBeforeReplace).toBe(0);
      expect(preRectRef.height).toBe(initialRectHeight);

      const mapAfter = h.app.scene.getNonDeletedElementsMap();
      const afterRect = h.app.scene.getNonDeletedElement(
        "fs-rect",
      ) as ExcalidrawBindableElement;
      const afterFree = h.app.scene.getNonDeletedElement(
        "fs-free-text",
      ) as ExcalidrawBindableElement;
      const afterRectSimple = h.app.scene.getNonDeletedElement(
        "fs-rect-simple",
      ) as ExcalidrawArrowElement;
      const afterRectElbow = h.app.scene.getNonDeletedElement(
        "fs-rect-elbow",
      ) as ExcalidrawElbowArrowElement;
      const afterFreeSimple = h.app.scene.getNonDeletedElement(
        "fs-free-simple",
      ) as ExcalidrawArrowElement;
      const afterFreeElbow = h.app.scene.getNonDeletedElement(
        "fs-free-elbow",
      ) as ExcalidrawElbowArrowElement;

      expect(afterRect.height).toBeGreaterThan(initialRectHeight + 50);
      expect(afterFree.height).toBeGreaterThan(initialFreeHeight + 30);

      expect(
        distanceToElement(
          afterRect,
          mapAfter,
          getArrowEndGlobal(afterRectSimple, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(afterRect) + 2);
      expect(
        distanceToElement(
          afterRect,
          mapAfter,
          getArrowEndGlobal(afterRectElbow, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(afterRect) + 2);
      expect(
        distanceToElement(
          afterFree,
          mapAfter,
          getArrowEndGlobal(afterFreeSimple, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(afterFree) + 2);
      expect(
        distanceToElement(
          afterFree,
          mapAfter,
          getArrowEndGlobal(afterFreeElbow, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(afterFree) + 2);

      // Undo must restore container height (not stay bloated!) & arrows
      API.executeAction(h.app.actionManager.actions.undo);
      const undoneRect = h.app.scene.getNonDeletedElement(
        "fs-rect",
      ) as ExcalidrawBindableElement;
      expect(undoneRect.height).toBeCloseTo(initialRectHeight, 2);

      // 1b: Active editingTextElement with empty selectedElementIds
      API.setSelectedElements([]);
      API.setAppState({
        editingTextElement: h.app.scene.getNonDeletedElement(
          "fs-rect-text",
        ) as ExcalidrawTextElement,
      });
      act(() => {
        h.app.actionManager.executeAction(actionChangeFontSize, "api", 36);
      });

      const editMap = h.app.scene.getNonDeletedElementsMap();
      const editRect = h.app.scene.getNonDeletedElement(
        "fs-rect",
      ) as ExcalidrawBindableElement;
      const editSimple = h.app.scene.getNonDeletedElement(
        "fs-rect-simple",
      ) as ExcalidrawArrowElement;
      const editElbow = h.app.scene.getNonDeletedElement(
        "fs-rect-elbow",
      ) as ExcalidrawElbowArrowElement;
      expect(editRect.height).toBeGreaterThan(initialRectHeight + 50);
      expect(
        distanceToElement(
          editRect,
          editMap,
          getArrowEndGlobal(editSimple, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(editRect) + 2);
      expect(
        distanceToElement(
          editRect,
          editMap,
          getArrowEndGlobal(editElbow, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(editRect) + 2);
    });

    it("actionChangeFontFamily caches editingTextElement container on FontPicker hover-cancel and restores container + bound arrows", async () => {
      const h = getTestHook();
      const multiLineText = "L1\nL2\nL3\nL4\nL5\nL6\nL7\nL8\nL9\nL10";
      const rect = API.createElement({
        type: "rectangle",
        id: "ff-rect",
        x: 0,
        y: 0,
        width: 120,
        height: 430,
        boundElements: [
          { id: "ff-rect-text", type: "text" },
          { id: "ff-simple", type: "arrow" },
          { id: "ff-elbow", type: "arrow" },
        ],
      });
      const rectText = API.createElement({
        type: "text",
        id: "ff-rect-text",
        x: 10,
        y: 10,
        width: 80,
        height: 414,
        text: multiLineText,
        fontSize: 36,
        fontFamily: FONT_FAMILY["Lilita One"],
        containerId: "ff-rect",
      });
      const simpleArrow = API.createElement({
        type: "arrow",
        id: "ff-simple",
        x: 60,
        y: 436,
        width: 0,
        height: 150,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 150)],
        startBinding: {
          elementId: "ff-rect",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });
      const elbowArrow = API.createElement({
        type: "arrow",
        id: "ff-elbow",
        elbowed: true,
        x: 60,
        y: 436,
        width: 120,
        height: 150,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 150)],
        startBinding: {
          elementId: "ff-rect",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });

      API.setElements([rect, rectText, simpleArrow, elbowArrow]);
      act(() => {
        redrawTextBoundingBox(
          h.app.scene.getNonDeletedElement(
            "ff-rect-text",
          ) as ExcalidrawTextElement,
          h.app.scene.getNonDeletedElement("ff-rect"),
          h.app.scene,
          h.app.renderEnvironment,
        );
        updateBoundElements(
          h.app.scene.getNonDeletedElement("ff-rect")!,
          h.app.scene,
        );
      });

      const initialHeight = h.app.scene.getNonDeletedElement("ff-rect")!.height;

      // Enter text editing on the bound text (selectedElementIds empty)
      API.setSelectedElements([]);
      API.setAppState({
        editingTextElement: h.app.scene.getNonDeletedElement(
          "ff-rect-text",
        ) as ExcalidrawTextElement,
      });

      const ownerDoc = h.app.ownerDocument;
      const ownerWin = h.app.ownerWindow as typeof globalThis;
      const prevResizeObserver = ownerWin.ResizeObserver;
      if (!ownerWin.ResizeObserver) {
        ownerWin.ResizeObserver = class ResizeObserver {
          observe() {}
          unobserve() {}
          disconnect() {}
        };
      }
      try {
        const trigger = queryByTestId(ownerDoc.body, "font-family-show-fonts");
        expect(trigger).not.toBeNull();
        act(() => {
          trigger!.click();
        });

        const excalifontOption = await waitFor(() => {
          const el = ownerDoc.querySelector<HTMLElement>(
            '.dropdown-menu.fonts [title="Excalifont"]',
          );
          expect(el).not.toBeNull();
          return el!;
        });

        // Hover taller-line-height Excalifont (1.25 vs Lilita One 1.15)
        fireEvent.mouseMove(excalifontOption);
        await waitFor(() => {
          expect(
            h.app.scene.getNonDeletedElement("ff-rect")!.height,
          ).toBeGreaterThan(initialHeight + 20);
        });

        const hoveredMap = h.app.scene.getNonDeletedElementsMap();
        const hoveredRect = h.app.scene.getNonDeletedElement(
          "ff-rect",
        ) as ExcalidrawBindableElement;
        expect(
          distanceToElement(
            hoveredRect,
            hoveredMap,
            getArrowEndGlobal(
              h.app.scene.getNonDeletedElement(
                "ff-simple",
              ) as ExcalidrawArrowElement,
              "start",
            ),
          ),
        ).toBeLessThanOrEqual(getBindingGap(hoveredRect) + 2);
        expect(
          distanceToElement(
            hoveredRect,
            hoveredMap,
            getArrowEndGlobal(
              h.app.scene.getNonDeletedElement(
                "ff-elbow",
              ) as ExcalidrawElbowArrowElement,
              "start",
            ),
          ),
        ).toBeLessThanOrEqual(getBindingGap(hoveredRect) + 2);

        const hoveredRectVersion = hoveredRect.version;
        const hoveredTextVersion =
          h.app.scene.getNonDeletedElement("ff-rect-text")!.version;

        // Cancel hover (close FontPicker without selecting -> resetAll: true)
        act(() => {
          trigger!.click();
        });
        await waitFor(() => {
          expect(h.app.state.openPopup).toBeNull();
        });

        const restoredMap = h.app.scene.getNonDeletedElementsMap();
        const restoredRect = h.app.scene.getNonDeletedElement(
          "ff-rect",
        ) as ExcalidrawBindableElement;
        const restoredText = h.app.scene.getNonDeletedElement(
          "ff-rect-text",
        ) as ExcalidrawTextElement;
        expect(restoredRect.height).toBeCloseTo(initialHeight, 2);
        // Blocker #2: resetAll must advance version monotonically (never roll back!)
        expect(restoredRect.version).toBeGreaterThan(hoveredRectVersion);
        expect(restoredText.version).toBeGreaterThan(hoveredTextVersion);
        expect(
          distanceToElement(
            restoredRect,
            restoredMap,
            getArrowEndGlobal(
              h.app.scene.getNonDeletedElement(
                "ff-simple",
              ) as ExcalidrawArrowElement,
              "start",
            ),
          ),
        ).toBeLessThanOrEqual(getBindingGap(restoredRect) + 2);
        expect(
          distanceToElement(
            restoredRect,
            restoredMap,
            getArrowEndGlobal(
              h.app.scene.getNonDeletedElement(
                "ff-elbow",
              ) as ExcalidrawElbowArrowElement,
              "start",
            ),
          ),
        ).toBeLessThanOrEqual(getBindingGap(restoredRect) + 2);
      } finally {
        ownerWin.ResizeObserver = prevResizeObserver;
      }
    });

    it("actionChangeFontFamily re-routes bound arrows after async fonts.load resolves", async () => {
      const h = getTestHook();
      const multiLineText = "L1\nL2\nL3\nL4\nL5\nL6\nL7\nL8\nL9\nL10";
      const rect = API.createElement({
        type: "rectangle",
        id: "ff-async-rect",
        x: 0,
        y: 0,
        width: 120,
        height: 430,
        boundElements: [
          { id: "ff-async-text", type: "text" },
          { id: "ff-async-simple", type: "arrow" },
          { id: "ff-async-elbow", type: "arrow" },
        ],
      });
      const rectText = API.createElement({
        type: "text",
        id: "ff-async-text",
        x: 10,
        y: 10,
        width: 80,
        height: 414,
        text: multiLineText,
        fontSize: 36,
        fontFamily: FONT_FAMILY["Lilita One"],
        containerId: "ff-async-rect",
      });
      const simpleArrow = API.createElement({
        type: "arrow",
        id: "ff-async-simple",
        x: 60,
        y: 436,
        width: 0,
        height: 150,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(0, 150)],
        startBinding: {
          elementId: "ff-async-rect",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });
      const elbowArrow = API.createElement({
        type: "arrow",
        id: "ff-async-elbow",
        elbowed: true,
        x: 60,
        y: 436,
        width: 120,
        height: 150,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 150)],
        startBinding: {
          elementId: "ff-async-rect",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: null,
      });

      API.setElements([rect, rectText, simpleArrow, elbowArrow]);
      act(() => {
        redrawTextBoundingBox(
          h.app.scene.getNonDeletedElement(
            "ff-async-text",
          ) as ExcalidrawTextElement,
          h.app.scene.getNonDeletedElement("ff-async-rect"),
          h.app.scene,
          h.app.renderEnvironment,
        );
        updateBoundElements(
          h.app.scene.getNonDeletedElement("ff-async-rect")!,
          h.app.scene,
        );
      });

      const initialHeight =
        h.app.scene.getNonDeletedElement("ff-async-rect")!.height;

      let resolveFonts!: (faces: FontFace[]) => void;
      const pendingFonts = new Promise<FontFace[]>((resolve) => {
        resolveFonts = resolve;
      });
      const ownerDoc = h.app.ownerDocument;
      const checkSpy = vi.spyOn(ownerDoc.fonts, "check").mockReturnValue(false);
      const loadSpy = vi
        .spyOn(ownerDoc.fonts, "load")
        .mockReturnValue(pendingFonts);

      try {
        API.setSelectedElements([
          h.app.scene.getNonDeletedElement("ff-async-rect")!,
        ]);
        // Blocker #1: stale async fonts.load resolving after a hover-leave /
        // font switch must NOT redraw the element or mutate container/arrows.
        let resolveStaleFonts!: (faces: FontFace[]) => void;
        const pendingStaleFonts = new Promise<FontFace[]>((resolve) => {
          resolveStaleFonts = resolve;
        });
        loadSpy.mockReturnValueOnce(pendingStaleFonts);
        act(() => {
          h.app.actionManager.executeAction(actionChangeFontFamily, "api", {
            currentItemFontFamily: FONT_FAMILY.Excalifont,
            currentHoveredFontFamily: null,
          });
        });

        // Switch to another unloaded font (Comic Shanns) before pendingStaleFonts resolves
        const pendingOtherFonts = new Promise<FontFace[]>(() => {});
        loadSpy.mockReturnValueOnce(pendingOtherFonts);
        act(() => {
          h.app.actionManager.executeAction(actionChangeFontFamily, "api", {
            currentItemFontFamily: FONT_FAMILY["Comic Shanns"],
            currentHoveredFontFamily: null,
          });
        });

        const rectVersionBeforeStaleResolve =
          h.app.scene.getNonDeletedElement("ff-async-rect")!.version;
        const rectHeightBeforeStaleResolve =
          h.app.scene.getNonDeletedElement("ff-async-rect")!.height;

        await act(async () => {
          resolveStaleFonts([]);
          await pendingStaleFonts;
        });

        expect(h.app.scene.getNonDeletedElement("ff-async-rect")!.version).toBe(
          rectVersionBeforeStaleResolve,
        );
        expect(h.app.scene.getNonDeletedElement("ff-async-rect")!.height).toBe(
          rectHeightBeforeStaleResolve,
        );

        // Now verify the active async font load DOES redraw and route arrows
        loadSpy.mockReturnValueOnce(pendingFonts);
        act(() => {
          h.app.actionManager.executeAction(actionChangeFontFamily, "api", {
            currentItemFontFamily: FONT_FAMILY.Excalifont,
            currentHoveredFontFamily: null,
          });
        });

        await act(async () => {
          resolveFonts([]);
          await pendingFonts;
        });

        const afterMap = h.app.scene.getNonDeletedElementsMap();
        const afterRect = h.app.scene.getNonDeletedElement(
          "ff-async-rect",
        ) as ExcalidrawBindableElement;
        expect(afterRect.height).toBeGreaterThan(initialHeight + 20);
        expect(
          distanceToElement(
            afterRect,
            afterMap,
            getArrowEndGlobal(
              h.app.scene.getNonDeletedElement(
                "ff-async-simple",
              ) as ExcalidrawArrowElement,
              "start",
            ),
          ),
        ).toBeLessThanOrEqual(getBindingGap(afterRect) + 2);
        expect(
          distanceToElement(
            afterRect,
            afterMap,
            getArrowEndGlobal(
              h.app.scene.getNonDeletedElement(
                "ff-async-elbow",
              ) as ExcalidrawElbowArrowElement,
              "start",
            ),
          ),
        ).toBeLessThanOrEqual(getBindingGap(afterRect) + 2);
      } finally {
        checkSpy.mockRestore();
        loadSpy.mockRestore();
      }
    });

    it("actionTextAutoResize batches multi-text bound simple & elbow arrows immutably and restores cleanly on Undo", () => {
      const h = getTestHook();
      const textA: ExcalidrawTextElement = {
        ...API.createElement({
          type: "text",
          id: "ar-text-a",
          x: 0,
          y: 0,
          width: 60,
          height: 100,
          text: "Alpha Beta Gamma Delta",
          fontSize: 20,
          boundElements: [
            { id: "ar-simple", type: "arrow" },
            { id: "ar-elbow", type: "arrow" },
          ],
        }),
        autoResize: false,
      };
      const textB: ExcalidrawTextElement = {
        ...API.createElement({
          type: "text",
          id: "ar-text-b",
          x: 400,
          y: 200,
          width: 60,
          height: 100,
          text: "One Two Three Four",
          fontSize: 20,
          boundElements: [
            { id: "ar-simple", type: "arrow" },
            { id: "ar-elbow", type: "arrow" },
          ],
        }),
        autoResize: false,
      };
      const simpleArrow = API.createElement({
        type: "arrow",
        id: "ar-simple",
        x: 30,
        y: 106,
        width: 400,
        height: 88,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(400, 88)],
        startBinding: {
          elementId: "ar-text-a",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: {
          elementId: "ar-text-b",
          fixedPoint: [0.5, 0],
          mode: "orbit",
        } as FixedPointBinding,
      });
      const elbowArrow = API.createElement({
        type: "arrow",
        id: "ar-elbow",
        elbowed: true,
        x: 30,
        y: 106,
        width: 400,
        height: 88,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(400, 88)],
        startBinding: {
          elementId: "ar-text-a",
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: {
          elementId: "ar-text-b",
          fixedPoint: [0.5, 0],
          mode: "orbit",
        } as FixedPointBinding,
      });

      API.setElements([textA, textB, simpleArrow, elbowArrow]);
      act(() => {
        redrawTextBoundingBox(
          h.app.scene.getNonDeletedElement(
            "ar-text-a",
          ) as ExcalidrawTextElement,
          null,
          h.app.scene,
          h.app.renderEnvironment,
        );
        redrawTextBoundingBox(
          h.app.scene.getNonDeletedElement(
            "ar-text-b",
          ) as ExcalidrawTextElement,
          null,
          h.app.scene,
          h.app.renderEnvironment,
        );
        updateBoundElements(
          h.app.scene.getNonDeletedElement("ar-text-a")!,
          h.app.scene,
        );
        updateBoundElements(
          h.app.scene.getNonDeletedElement("ar-text-b")!,
          h.app.scene,
        );
        const liveElbow = h.app.scene.getNonDeletedElement(
          "ar-elbow",
        ) as ExcalidrawElbowArrowElement;
        h.app.scene.mutateElement(
          liveElbow,
          updateElbowArrowPoints(
            liveElbow,
            h.app.scene.getNonDeletedElementsMap(),
            { points: liveElbow.points },
          ),
        );
        h.app.store.scheduleCapture();
        h.app.setState({});
      });

      const preSimpleRef = h.app.scene.getNonDeletedElement(
        "ar-simple",
      ) as ExcalidrawArrowElement;
      const preSimpleVersion = preSimpleRef.version;
      const initialAHeight =
        h.app.scene.getNonDeletedElement("ar-text-a")!.height;
      const initialBHeight =
        h.app.scene.getNonDeletedElement("ar-text-b")!.height;

      API.setSelectedElements([
        h.app.scene.getNonDeletedElement("ar-text-a")!,
        h.app.scene.getNonDeletedElement("ar-text-b")!,
      ]);

      let replaceCalled = false;
      let triggerCallsBeforeReplace = 0;
      const replaceSpy = vi
        .spyOn(h.app.scene, "replaceAllElements")
        .mockImplementation(function (this: typeof h.app.scene, nextElements) {
          replaceCalled = true;
          return Object.getPrototypeOf(h.app.scene).replaceAllElements.call(
            this,
            nextElements,
          );
        });
      const triggerSpy = vi
        .spyOn(h.app.scene, "triggerUpdate")
        .mockImplementation(function (this: typeof h.app.scene) {
          if (!replaceCalled) {
            triggerCallsBeforeReplace++;
          }
          return Object.getPrototypeOf(h.app.scene).triggerUpdate.call(this);
        });

      try {
        API.executeAction(actionTextAutoResize);
      } finally {
        replaceSpy.mockRestore();
        triggerSpy.mockRestore();
      }

      expect(triggerCallsBeforeReplace).toBe(0);
      expect(preSimpleRef.version).toBe(preSimpleVersion);

      const afterMap = h.app.scene.getNonDeletedElementsMap();
      const afterA = h.app.scene.getNonDeletedElement(
        "ar-text-a",
      ) as ExcalidrawBindableElement;
      const afterB = h.app.scene.getNonDeletedElement(
        "ar-text-b",
      ) as ExcalidrawBindableElement;
      const afterSimple = h.app.scene.getNonDeletedElement(
        "ar-simple",
      ) as ExcalidrawArrowElement;
      const afterElbow = h.app.scene.getNonDeletedElement(
        "ar-elbow",
      ) as ExcalidrawElbowArrowElement;

      expect(afterA.height).toBeLessThan(initialAHeight - 40);
      expect(afterB.height).toBeLessThan(initialBHeight - 40);

      // BOTH start (textA) AND end (textB) of BOTH simple & elbow arrows must attach
      expect(
        distanceToElement(
          afterA,
          afterMap,
          getArrowEndGlobal(afterSimple, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(afterA) + 2);
      expect(
        distanceToElement(
          afterB,
          afterMap,
          getArrowEndGlobal(afterSimple, "end"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(afterB) + 2);
      expect(
        distanceToElement(
          afterA,
          afterMap,
          getArrowEndGlobal(afterElbow, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(afterA) + 2);
      expect(
        distanceToElement(
          afterB,
          afterMap,
          getArrowEndGlobal(afterElbow, "end"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(afterB) + 2);

      // Undo must restore both texts AND both arrows cleanly
      API.executeAction(h.app.actionManager.actions.undo);
      const undoneMap = h.app.scene.getNonDeletedElementsMap();
      const undoneA = h.app.scene.getNonDeletedElement(
        "ar-text-a",
      ) as ExcalidrawBindableElement;
      const undoneB = h.app.scene.getNonDeletedElement(
        "ar-text-b",
      ) as ExcalidrawBindableElement;
      const undoneSimple = h.app.scene.getNonDeletedElement(
        "ar-simple",
      ) as ExcalidrawArrowElement;
      const undoneElbow = h.app.scene.getNonDeletedElement(
        "ar-elbow",
      ) as ExcalidrawElbowArrowElement;

      expect(undoneA.height).toBeCloseTo(initialAHeight, 2);
      expect(undoneB.height).toBeCloseTo(initialBHeight, 2);
      expect(
        distanceToElement(
          undoneA,
          undoneMap,
          getArrowEndGlobal(undoneSimple, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(undoneA) + 2);
      expect(
        distanceToElement(
          undoneB,
          undoneMap,
          getArrowEndGlobal(undoneSimple, "end"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(undoneB) + 2);
      expect(
        distanceToElement(
          undoneA,
          undoneMap,
          getArrowEndGlobal(undoneElbow, "start"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(undoneA) + 2);
      expect(
        distanceToElement(
          undoneB,
          undoneMap,
          getArrowEndGlobal(undoneElbow, "end"),
        ),
      ).toBeLessThanOrEqual(getBindingGap(undoneB) + 2);
    });
  });

  describe("arrow type and arrowhead actions (#78)", () => {
    it("actionChangeArrowType skips already-matching arrows (preserving fixedSegments & version) and dismisses linear editor synchronously without calling dismissLinearEditor", () => {
      const h = getTestHook();
      const fixedSegments = [
        {
          index: 2,
          start: pointFrom<LocalPoint>(0, -80),
          end: pointFrom<LocalPoint>(200, -80),
        },
      ];
      const alreadyElbow: NonDeleted<ExcalidrawElbowArrowElement> = {
        ...(API.createElement({
          type: "arrow",
          id: "at-elbow",
          x: 50,
          y: 120,
          width: 200,
          height: 160,
          elbowed: true,
          roundness: null,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(0, -80),
            pointFrom<LocalPoint>(200, -80),
            pointFrom<LocalPoint>(200, 80),
          ],
        }) as NonDeleted<ExcalidrawElbowArrowElement>),
        fixedSegments,
      };
      const sharpArrow = API.createElement({
        type: "arrow",
        id: "at-sharp",
        x: 50,
        y: 300,
        width: 180,
        height: 60,
        elbowed: false,
        roundness: null,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(180, 60)],
      });

      API.updateScene({
        elements: [alreadyElbow, sharpArrow],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const elbowBefore = h.app.scene.getNonDeletedElement(
        "at-elbow",
      ) as NonDeleted<ExcalidrawElbowArrowElement>;
      expect(elbowBefore.fixedSegments).toEqual(fixedSegments);
      const elbowVersionBefore = elbowBefore.version;

      API.setSelectedElements([
        elbowBefore,
        h.app.scene.getNonDeletedElement("at-sharp")!,
      ]);
      act(() => {
        h.app.actionManager.executeAction(
          actionChangeArrowType,
          "ui",
          ARROW_TYPE.elbow,
        );
      });

      const elbowAfter = h.app.scene.getNonDeletedElement(
        "at-elbow",
      ) as ExcalidrawElbowArrowElement;
      const sharpAfter = h.app.scene.getNonDeletedElement(
        "at-sharp",
      ) as ExcalidrawArrowElement;

      expect(elbowAfter.version).toBe(elbowVersionBefore);
      expect(elbowAfter.fixedSegments).toEqual(fixedSegments);
      expect(elbowAfter.points).toEqual(elbowBefore.points);
      expect(sharpAfter.elbowed).toBe(true);

      // Converting a sharp arrow while in point-editing mode must clear isEditing
      // synchronously without calling async app.dismissLinearEditor()
      const editingSharp = API.createElement({
        type: "arrow",
        id: "at-editing-sharp",
        x: 300,
        y: 300,
        width: 140,
        height: 80,
        elbowed: false,
        roundness: null,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(140, 80)],
      });
      API.updateScene({
        elements: [editingSharp],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      const liveEditingSharp = h.app.scene.getNonDeletedElement(
        "at-editing-sharp",
      ) as NonDeleted<ExcalidrawArrowElement>;
      API.setAppState({
        selectedElementIds: { [liveEditingSharp.id]: true },
        selectedLinearElement: new LinearElementEditor(
          liveEditingSharp,
          h.app.scene.getNonDeletedElementsMap(),
          true,
        ),
      });
      expect(h.state.selectedLinearElement?.isEditing).toBe(true);

      const dismissSpy = vi.spyOn(h.app, "dismissLinearEditor");
      try {
        act(() => {
          h.app.actionManager.executeAction(
            actionChangeArrowType,
            "ui",
            ARROW_TYPE.elbow,
          );
        });
        expect(dismissSpy).not.toHaveBeenCalled();
        expect(h.state.selectedLinearElement?.isEditing).toBe(false);
        expect(
          (
            h.app.scene.getNonDeletedElement(
              "at-editing-sharp",
            ) as ExcalidrawArrowElement
          ).elbowed,
        ).toBe(true);
      } finally {
        dismissSpy.mockRestore();
      }
    });

    it("actionChangeArrowType immutably re-wraps bound text labels when arrow width changes and undoes cleanly", () => {
      const h = getTestHook();
      // Wide U-detour elbow arrow (width 640) whose endpoints are only 40px apart horizontally
      const elbow = API.createElement({
        type: "arrow",
        id: "at-label-elbow",
        x: 50,
        y: 120,
        width: 640,
        height: 120,
        elbowed: true,
        roundness: null,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(640, 0),
          pointFrom<LocalPoint>(640, 120),
          pointFrom<LocalPoint>(40, 120),
        ],
        boundElements: [{ id: "at-label-text", type: "text" }],
      });
      const originalText = "One Two Three Four Five Six";
      const label = API.createElement({
        type: "text",
        id: "at-label-text",
        x: 120,
        y: 100,
        width: 320,
        height: 25,
        fontSize: 20,
        text: originalText,
        containerId: elbow.id,
      });

      API.updateScene({
        elements: [elbow, label],
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      act(() => {
        const liveLabel = h.app.scene.getNonDeletedElement(
          "at-label-text",
        ) as ExcalidrawTextElement;
        const liveElbow = h.app.scene.getNonDeletedElement(
          "at-label-elbow",
        ) as ExcalidrawElbowArrowElement;
        redrawTextBoundingBox(liveLabel, liveElbow, h.app.scene);
        h.app.store.scheduleCapture();
        h.app.setState({});
      });

      const preTextRef = h.app.scene.getNonDeletedElement(
        "at-label-text",
      ) as ExcalidrawTextElement;
      const preTextVersion = preTextRef.version;
      const preTextContent = preTextRef.text;
      const preTextWidth = preTextRef.width;
      const preTextHeight = preTextRef.height;
      expect(preTextContent).toBe(originalText);

      API.setSelectedElements([
        h.app.scene.getNonDeletedElement("at-label-elbow")!,
      ]);
      act(() => {
        h.app.actionManager.executeAction(
          actionChangeArrowType,
          "ui",
          ARROW_TYPE.sharp,
        );
      });

      // Pre-action live text object must NOT be mutated in place
      expect(preTextRef.version).toBe(preTextVersion);

      const afterArrow = h.app.scene.getNonDeletedElement(
        "at-label-elbow",
      ) as ExcalidrawArrowElement;
      const afterText = h.app.scene.getNonDeletedElement(
        "at-label-text",
      ) as ExcalidrawTextElement;

      expect(afterArrow.elbowed).toBe(false);
      expect(afterArrow.width).toBeCloseTo(40, 2);
      expect(afterText.text).toContain("\n");
      expect(afterText.width).toBeLessThan(preTextWidth);
      expect(afterText.height).toBeGreaterThan(preTextHeight);

      // Single Undo restores both arrow and label cleanly
      API.executeAction(h.app.actionManager.actions.undo);

      const undoneArrow = h.app.scene.getNonDeletedElement(
        "at-label-elbow",
      ) as ExcalidrawArrowElement;
      const undoneText = h.app.scene.getNonDeletedElement(
        "at-label-text",
      ) as ExcalidrawTextElement;

      expect(undoneArrow.elbowed).toBe(true);
      expect(undoneText.text).toBe(preTextContent);
      expect(undoneText.width).toBeCloseTo(preTextWidth, 2);
    });

    it("actionChangeArrowhead ignores line elements in mixed selections and skips unchanged arrowheads", () => {
      const h = getTestHook();
      const line = API.createElement({
        type: "line",
        id: "ah-line",
        x: 0,
        y: 0,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
      });
      const alreadyTriangle = API.createElement({
        type: "arrow",
        id: "ah-already",
        x: 0,
        y: 60,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        startArrowhead: null,
        endArrowhead: "triangle",
      });
      const plainArrow = API.createElement({
        type: "arrow",
        id: "ah-plain",
        x: 0,
        y: 120,
        width: 120,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
        startArrowhead: null,
        endArrowhead: null,
      });

      API.updateScene({
        elements: [line, alreadyTriangle, plainArrow],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const lineVersionBefore =
        h.app.scene.getNonDeletedElement("ah-line")!.version;
      const alreadyVersionBefore =
        h.app.scene.getNonDeletedElement("ah-already")!.version;
      const plainVersionBefore =
        h.app.scene.getNonDeletedElement("ah-plain")!.version;

      API.setSelectedElements([
        h.app.scene.getNonDeletedElement("ah-line")!,
        h.app.scene.getNonDeletedElement("ah-already")!,
        h.app.scene.getNonDeletedElement("ah-plain")!,
      ]);

      act(() => {
        h.app.actionManager.executeAction(actionChangeArrowhead, "ui", {
          position: "end",
          type: "triangle",
        });
      });

      const lineAfter = h.app.scene.getNonDeletedElement("ah-line")!;
      const alreadyAfter = h.app.scene.getNonDeletedElement(
        "ah-already",
      ) as ExcalidrawArrowElement;
      const plainAfter = h.app.scene.getNonDeletedElement(
        "ah-plain",
      ) as ExcalidrawArrowElement;

      expect(lineAfter.type).toBe("line");
      expect(
        (lineAfter as unknown as { endArrowhead: unknown }).endArrowhead,
      ).toBeNull();
      expect(lineAfter.version).toBe(lineVersionBefore);

      expect(alreadyAfter.endArrowhead).toBe("triangle");
      expect(alreadyAfter.version).toBe(alreadyVersionBefore);

      expect(plainAfter.endArrowhead).toBe("triangle");
      expect(plainAfter.version).toBeGreaterThan(plainVersionBefore);
    });

    it("actionChangeArrowhead immutably re-wraps bound text on labeled elbow arrows when route width changes and undoes cleanly", () => {
      const h = getTestHook();
      // 90-degree rotation of elbowArrow.test.tsx's short-leg test:
      // rectA bottom-center (x=330) to rectB left-center (x=346) gives a ~16px
      // horizontal width with endArrowhead: null; adding endArrowhead: "arrow"
      // forces a wider horizontal entry leg (width ~46px), widening maxWidth
      // above minWidth (fontSize * 11 = 22px) and re-wrapping the bound label.
      const rectA = API.createElement({
        type: "rectangle",
        id: "ah-rect-a",
        x: 200,
        y: 0,
        width: 260,
        height: 80,
        boundElements: [{ id: "ah-elbow", type: "arrow" }],
      });
      const rectB = API.createElement({
        type: "rectangle",
        id: "ah-rect-b",
        x: 346,
        y: 180,
        width: 200,
        height: 200,
        boundElements: [{ id: "ah-elbow", type: "arrow" }],
      });
      const elbow = API.createElement({
        type: "arrow",
        id: "ah-elbow",
        x: 330,
        y: 86,
        width: 10,
        height: 194,
        elbowed: true,
        roundness: null,
        startArrowhead: null,
        endArrowhead: null,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(10, 194)],
        startBinding: {
          elementId: rectA.id,
          fixedPoint: [0.5, 1],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: {
          elementId: rectB.id,
          fixedPoint: [0, 0.5],
          mode: "orbit",
        } as FixedPointBinding,
        boundElements: [{ id: "ah-elbow-label", type: "text" }],
      });
      const originalText = "Alpha Beta Gamma Delta Epsilon Zeta";
      const label = API.createElement({
        type: "text",
        id: "ah-elbow-label",
        x: 320,
        y: 180,
        width: 60,
        height: 10,
        fontSize: 2,
        text: originalText,
        containerId: elbow.id,
      });

      API.updateScene({
        elements: [rectA, rectB, elbow, label],
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      act(() => {
        const liveElbow = h.app.scene.getNonDeletedElement(
          "ah-elbow",
        ) as ExcalidrawElbowArrowElement;
        h.app.scene.mutateElement(
          liveElbow,
          updateElbowArrowPoints(
            liveElbow,
            h.app.scene.getNonDeletedElementsMap(),
            { points: liveElbow.points },
          ),
        );
        const liveLabel = h.app.scene.getNonDeletedElement(
          "ah-elbow-label",
        ) as ExcalidrawTextElement;
        redrawTextBoundingBox(
          liveLabel,
          h.app.scene.getNonDeletedElement("ah-elbow")!,
          h.app.scene,
        );
        h.app.store.scheduleCapture();
        h.app.setState({});
      });

      const preArrow = h.app.scene.getNonDeletedElement(
        "ah-elbow",
      ) as ExcalidrawElbowArrowElement;
      const preTextRef = h.app.scene.getNonDeletedElement(
        "ah-elbow-label",
      ) as ExcalidrawTextElement;
      const preTextVersion = preTextRef.version;
      const preTextContent = preTextRef.text;
      const preTextWidth = preTextRef.width;
      expect(preTextContent).toContain("\n");

      API.setSelectedElements([h.app.scene.getNonDeletedElement("ah-elbow")!]);
      act(() => {
        h.app.actionManager.executeAction(actionChangeArrowhead, "ui", {
          position: "end",
          type: "arrow",
        });
      });

      expect(preTextRef.version).toBe(preTextVersion);

      const afterArrow = h.app.scene.getNonDeletedElement(
        "ah-elbow",
      ) as ExcalidrawElbowArrowElement;
      const afterText = h.app.scene.getNonDeletedElement(
        "ah-elbow-label",
      ) as ExcalidrawTextElement;

      expect(afterArrow.endArrowhead).toBe("arrow");
      expect(afterArrow.width).toBeGreaterThan(preArrow.width + 20);
      expect(afterText.width).toBeGreaterThan(preTextWidth);

      API.executeAction(h.app.actionManager.actions.undo);

      const undoneArrow = h.app.scene.getNonDeletedElement(
        "ah-elbow",
      ) as ExcalidrawElbowArrowElement;
      const undoneText = h.app.scene.getNonDeletedElement(
        "ah-elbow-label",
      ) as ExcalidrawTextElement;

      expect(undoneArrow.endArrowhead).toBeNull();
      expect(undoneArrow.width).toBeCloseTo(preArrow.width, 2);
      expect(undoneText.text).toBe(preTextContent);
      expect(undoneText.width).toBeCloseTo(preTextWidth, 2);
    });

    it("actionChangeRoundness immediately re-routes bound simple and elbow arrows across sharp/round outlines with zero Undo/Redo jump (#135a)", () => {
      const h = getTestHook();
      const rect = API.createElement({
        type: "rectangle",
        id: "rnd135a-rect",
        x: 0,
        y: 0,
        width: 120,
        height: 120,
        strokeWidth: STROKE_WIDTH.bold,
        roundness: null,
      });
      const diamond = API.createElement({
        type: "diamond",
        id: "rnd135a-diamond",
        x: 0,
        y: 300,
        width: 120,
        height: 120,
        strokeWidth: STROKE_WIDTH.bold,
        roundness: null,
      });
      const cornerArrow = API.createElement({
        type: "arrow",
        id: "rnd135a-corner-arrow",
        x: 126,
        y: 126,
        width: 174,
        height: 174,
        roundness: null,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(174, 174)],
      }) as NonDeleted<ExcalidrawArrowElement>;
      const diamondArrow = API.createElement({
        type: "arrow",
        id: "rnd135a-diamond-arrow",
        x: 127,
        y: 360,
        width: 173,
        height: 0,
        roundness: null,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(173, 0)],
      }) as NonDeleted<ExcalidrawArrowElement>;
      const elbowTarget = API.createElement({
        type: "rectangle",
        id: "rnd135a-elbow-target",
        x: 320,
        y: 20,
        width: 100,
        height: 80,
        roundness: null,
      });
      const elbowArrow = API.createElement({
        type: "arrow",
        id: "rnd135a-elbow-arrow",
        x: 127,
        y: 10,
        width: 186,
        height: 50,
        elbowed: true,
        roundness: null,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(186, 50)],
      }) as NonDeleted<ExcalidrawElbowArrowElement>;

      API.updateScene({
        elements: [
          rect,
          diamond,
          elbowTarget,
          cornerArrow,
          diamondArrow,
          elbowArrow,
        ],
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      act(() => {
        const liveRect = h.app.scene.getNonDeletedElement(
          rect.id,
        ) as NonDeleted<ExcalidrawBindableElement>;
        const liveDiamond = h.app.scene.getNonDeletedElement(
          diamond.id,
        ) as NonDeleted<ExcalidrawBindableElement>;
        const liveElbowTarget = h.app.scene.getNonDeletedElement(
          elbowTarget.id,
        ) as NonDeleted<ExcalidrawBindableElement>;
        const liveCorner = h.app.scene.getNonDeletedElement(
          cornerArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>;
        const liveDiamondArrow = h.app.scene.getNonDeletedElement(
          diamondArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>;
        const liveElbow = h.app.scene.getNonDeletedElement(
          elbowArrow.id,
        ) as NonDeleted<ExcalidrawElbowArrowElement>;

        bindBindingElementToFixedPoint(
          liveCorner,
          liveRect,
          "start",
          [0.5, 0.5],
          h.app.scene,
        );
        updateBoundArrow(
          liveCorner,
          h.app.scene,
          h.app.scene.getNonDeletedElementsMap(),
        );

        bindBindingElementToFixedPoint(
          liveDiamondArrow,
          liveDiamond,
          "start",
          [0.5, 0.5],
          h.app.scene,
        );
        updateBoundArrow(
          liveDiamondArrow,
          h.app.scene,
          h.app.scene.getNonDeletedElementsMap(),
        );

        bindBindingElementToFixedPoint(
          liveElbow,
          liveRect,
          "start",
          [1, 0.08],
          h.app.scene,
        );
        bindBindingElementToFixedPoint(
          liveElbow,
          liveElbowTarget,
          "end",
          [0, 0.5],
          h.app.scene,
        );
        updateBoundArrow(
          liveElbow,
          h.app.scene,
          h.app.scene.getNonDeletedElementsMap(),
        );

        h.app.store.scheduleCapture();
        h.app.setState({});
      });

      const sharpCornerStart = getArrowEndGlobal(
        h.app.scene.getNonDeletedElement(
          cornerArrow.id,
        ) as ExcalidrawArrowElement,
        "start",
      );
      const sharpDiamondStart = getArrowEndGlobal(
        h.app.scene.getNonDeletedElement(
          diamondArrow.id,
        ) as ExcalidrawArrowElement,
        "start",
      );
      const sharpElbowStart = getArrowEndGlobal(
        h.app.scene.getNonDeletedElement(
          elbowArrow.id,
        ) as ExcalidrawArrowElement,
        "start",
      );

      API.setSelectedElements([
        h.app.scene.getNonDeletedElement(rect.id)!,
        h.app.scene.getNonDeletedElement(diamond.id)!,
      ]);
      act(() => {
        h.app.actionManager.executeAction(actionChangeRoundness, "ui", "round");
      });

      const mapRound = h.app.scene.getNonDeletedElementsMap();
      const rectRound = mapRound.get(
        rect.id,
      ) as NonDeleted<ExcalidrawBindableElement>;
      const diamondRound = mapRound.get(
        diamond.id,
      ) as NonDeleted<ExcalidrawBindableElement>;
      const cornerRound = mapRound.get(
        cornerArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      const diamondArrowRound = mapRound.get(
        diamondArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      const elbowRound = mapRound.get(
        elbowArrow.id,
      ) as NonDeleted<ExcalidrawElbowArrowElement>;

      const roundCornerStart = getArrowEndGlobal(cornerRound, "start");
      const roundDiamondStart = getArrowEndGlobal(diamondArrowRound, "start");
      const roundElbowStart = getArrowEndGlobal(elbowRound, "start");

      // Rounding pulls corner/vertex outline inward significantly (> 5px)
      expect(sharpCornerStart[0] - roundCornerStart[0]).toBeGreaterThan(5);
      expect(sharpCornerStart[1] - roundCornerStart[1]).toBeGreaterThan(5);
      expect(
        distanceToElement(rectRound, mapRound, roundCornerStart),
      ).toBeCloseTo(getBindingGap(rectRound), 1);

      expect(sharpDiamondStart[0] - roundDiamondStart[0]).toBeGreaterThan(3);
      expect(
        distanceToElement(diamondRound, mapRound, roundDiamondStart),
      ).toBeCloseTo(getBindingGap(diamondRound), 1);

      // Elbow arrow remains validly routed against the rounded rectangle
      expect(elbowRound.startBinding?.elementId).toBe(rect.id);
      expect(elbowRound.endBinding?.elementId).toBe(elbowTarget.id);

      // Undo restores sharp outlines & exact sharp arrow endpoints (zero jump)
      API.executeAction(h.app.actionManager.actions.undo);
      const mapUndo = h.app.scene.getNonDeletedElementsMap();
      const cornerUndoStart = getArrowEndGlobal(
        mapUndo.get(cornerArrow.id) as ExcalidrawArrowElement,
        "start",
      );
      const diamondUndoStart = getArrowEndGlobal(
        mapUndo.get(diamondArrow.id) as ExcalidrawArrowElement,
        "start",
      );
      const elbowUndoStart = getArrowEndGlobal(
        mapUndo.get(elbowArrow.id) as ExcalidrawArrowElement,
        "start",
      );
      expect(cornerUndoStart[0]).toBeCloseTo(sharpCornerStart[0], 3);
      expect(cornerUndoStart[1]).toBeCloseTo(sharpCornerStart[1], 3);
      expect(diamondUndoStart[0]).toBeCloseTo(sharpDiamondStart[0], 3);
      expect(elbowUndoStart[0]).toBeCloseTo(sharpElbowStart[0], 3);
      expect(elbowUndoStart[1]).toBeCloseTo(sharpElbowStart[1], 3);

      // Redo restores exact round endpoints with zero jump
      API.executeAction(h.app.actionManager.actions.redo);
      const mapRedo = h.app.scene.getNonDeletedElementsMap();
      const cornerRedoStart = getArrowEndGlobal(
        mapRedo.get(cornerArrow.id) as ExcalidrawArrowElement,
        "start",
      );
      const diamondRedoStart = getArrowEndGlobal(
        mapRedo.get(diamondArrow.id) as ExcalidrawArrowElement,
        "start",
      );
      const elbowRedoStart = getArrowEndGlobal(
        mapRedo.get(elbowArrow.id) as ExcalidrawArrowElement,
        "start",
      );
      expect(cornerRedoStart[0]).toBeCloseTo(roundCornerStart[0], 3);
      expect(cornerRedoStart[1]).toBeCloseTo(roundCornerStart[1], 3);
      expect(diamondRedoStart[0]).toBeCloseTo(roundDiamondStart[0], 3);
      expect(elbowRedoStart[0]).toBeCloseTo(roundElbowStart[0], 3);
      expect(elbowRedoStart[1]).toBeCloseTo(roundElbowStart[1], 3);

      // Toggle back round -> sharp restores exact sharp outline immediately
      API.setSelectedElements([
        h.app.scene.getNonDeletedElement(rect.id)!,
        h.app.scene.getNonDeletedElement(diamond.id)!,
      ]);
      act(() => {
        h.app.actionManager.executeAction(actionChangeRoundness, "ui", "sharp");
      });
      const mapSharpAgain = h.app.scene.getNonDeletedElementsMap();
      const cornerSharpAgain = getArrowEndGlobal(
        mapSharpAgain.get(cornerArrow.id) as ExcalidrawArrowElement,
        "start",
      );
      const diamondSharpAgain = getArrowEndGlobal(
        mapSharpAgain.get(diamondArrow.id) as ExcalidrawArrowElement,
        "start",
      );
      expect(cornerSharpAgain[0]).toBeCloseTo(sharpCornerStart[0], 2);
      expect(cornerSharpAgain[1]).toBeCloseTo(sharpCornerStart[1], 2);
      expect(diamondSharpAgain[0]).toBeCloseTo(sharpDiamondStart[0], 2);
    });

    it("actionChangeStrokeWidth immediately adjusts bound simple & elbow arrows by strokeWidth/2 and preserves Undo/Redo parity (#135a)", () => {
      const h = getTestHook();
      const rectA = API.createElement({
        type: "rectangle",
        id: "sw135a-rect-a",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        strokeWidth: STROKE_WIDTH.thin,
        roundness: null,
      });
      const rectB = API.createElement({
        type: "rectangle",
        id: "sw135a-rect-b",
        x: 260,
        y: 0,
        width: 100,
        height: 80,
        strokeWidth: STROKE_WIDTH.thin,
        roundness: null,
      });
      const rectC = API.createElement({
        type: "rectangle",
        id: "sw135a-rect-c",
        x: 0,
        y: 180,
        width: 100,
        height: 80,
        strokeWidth: STROKE_WIDTH.thin,
        roundness: null,
      });
      const simpleArrow = API.createElement({
        type: "arrow",
        id: "sw135a-simple",
        x: 106,
        y: 40,
        width: 148,
        height: 0,
        roundness: null,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(148, 0)],
      }) as NonDeleted<ExcalidrawArrowElement>;
      const elbowArrow = API.createElement({
        type: "arrow",
        id: "sw135a-elbow",
        x: 106,
        y: 40,
        width: 56,
        height: 134,
        elbowed: true,
        roundness: null,
        startArrowhead: "arrow",
        endArrowhead: "arrow",
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(56, 134)],
      }) as NonDeleted<ExcalidrawElbowArrowElement>;

      API.updateScene({
        elements: [rectA, rectB, rectC, simpleArrow, elbowArrow],
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      act(() => {
        const liveA = h.app.scene.getNonDeletedElement(
          rectA.id,
        ) as NonDeleted<ExcalidrawBindableElement>;
        const liveB = h.app.scene.getNonDeletedElement(
          rectB.id,
        ) as NonDeleted<ExcalidrawBindableElement>;
        const liveC = h.app.scene.getNonDeletedElement(
          rectC.id,
        ) as NonDeleted<ExcalidrawBindableElement>;
        const liveSimple = h.app.scene.getNonDeletedElement(
          simpleArrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>;
        const liveElbow = h.app.scene.getNonDeletedElement(
          elbowArrow.id,
        ) as NonDeleted<ExcalidrawElbowArrowElement>;

        bindBindingElementToFixedPoint(
          liveSimple,
          liveA,
          "start",
          [0.5, 0.5],
          h.app.scene,
        );
        bindBindingElementToFixedPoint(
          liveSimple,
          liveB,
          "end",
          [0.5, 0.5],
          h.app.scene,
        );
        updateBoundArrow(
          liveSimple,
          h.app.scene,
          h.app.scene.getNonDeletedElementsMap(),
        );

        bindBindingElementToFixedPoint(
          liveElbow,
          liveA,
          "start",
          [1, 0.5],
          h.app.scene,
        );
        bindBindingElementToFixedPoint(
          liveElbow,
          liveC,
          "end",
          [1, 0.5],
          h.app.scene,
        );
        updateBoundArrow(
          liveElbow,
          h.app.scene,
          h.app.scene.getNonDeletedElementsMap(),
        );

        h.app.store.scheduleCapture();
        h.app.setState({});
      });

      const thinSimpleStart = getArrowEndGlobal(
        h.app.scene.getNonDeletedElement(
          simpleArrow.id,
        ) as ExcalidrawArrowElement,
        "start",
      );
      const thinElbowPoints = (
        h.app.scene.getNonDeletedElement(
          elbowArrow.id,
        ) as ExcalidrawElbowArrowElement
      ).points.map((pt) => [pt[0], pt[1]]);
      expect(thinSimpleStart[0]).toBeCloseTo(
        100 + getBindingGap({ strokeWidth: STROKE_WIDTH.thin }),
        2,
      );

      // Change strokeWidth: thin (1) -> bold (4) => binding gap grows +1.5px (5.5 -> 7.0)
      API.setSelectedElements([h.app.scene.getNonDeletedElement(rectA.id)!]);
      act(() => {
        h.app.actionManager.executeAction(
          actionChangeStrokeWidth,
          "ui",
          "bold",
        );
      });

      const mapBold = h.app.scene.getNonDeletedElementsMap();
      const rectABold = mapBold.get(
        rectA.id,
      ) as NonDeleted<ExcalidrawBindableElement>;
      const simpleBold = mapBold.get(
        simpleArrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      const elbowBold = mapBold.get(
        elbowArrow.id,
      ) as NonDeleted<ExcalidrawElbowArrowElement>;

      const boldSimpleStart = getArrowEndGlobal(simpleBold, "start");
      expect(rectABold.strokeWidth).toBe(STROKE_WIDTH.bold);
      expect(boldSimpleStart[0]).toBeCloseTo(100 + getBindingGap(rectABold), 2);
      expect(boldSimpleStart[0] - thinSimpleStart[0]).toBeCloseTo(
        (STROKE_WIDTH.bold - STROKE_WIDTH.thin) / 2,
        2,
      );

      // Elbow arrow route must match fresh updateElbowArrowPoints oracle for bold strokeWidth
      const expectedElbowBold = updateElbowArrowPoints(elbowBold, mapBold, {
        points: [
          elbowBold.points[0],
          elbowBold.points[elbowBold.points.length - 1],
        ],
      });
      const expectedBoldPts = expectedElbowBold.points ?? elbowBold.points;
      expect(elbowBold.points).toHaveLength(expectedBoldPts.length);
      for (let i = 0; i < expectedBoldPts.length; i++) {
        expect(elbowBold.points[i][0]).toBeCloseTo(expectedBoldPts[i][0], 2);
        expect(elbowBold.points[i][1]).toBeCloseTo(expectedBoldPts[i][1], 2);
      }
      // Elbow horizontal dongle shifted outward when rectA's gap grew from 5.5 -> 7.0
      expect(elbowBold.points[1][0]).toBeGreaterThan(thinElbowPoints[1][0] + 5);

      const boldElbowPtsSnapshot = elbowBold.points.map((pt) => [pt[0], pt[1]]);

      // Undo restores exact thin gap & elbow points with zero jump
      API.executeAction(h.app.actionManager.actions.undo);
      const mapUndo = h.app.scene.getNonDeletedElementsMap();
      const simpleUndoStart = getArrowEndGlobal(
        mapUndo.get(simpleArrow.id) as ExcalidrawArrowElement,
        "start",
      );
      const elbowUndo = mapUndo.get(
        elbowArrow.id,
      ) as ExcalidrawElbowArrowElement;
      expect(simpleUndoStart[0]).toBeCloseTo(thinSimpleStart[0], 3);
      expect(elbowUndo.points[1][0]).toBeCloseTo(thinElbowPoints[1][0], 3);

      // Redo restores exact bold gap & elbow points with zero jump
      API.executeAction(h.app.actionManager.actions.redo);
      const mapRedo = h.app.scene.getNonDeletedElementsMap();
      const simpleRedoStart = getArrowEndGlobal(
        mapRedo.get(simpleArrow.id) as ExcalidrawArrowElement,
        "start",
      );
      const elbowRedo = mapRedo.get(
        elbowArrow.id,
      ) as ExcalidrawElbowArrowElement;
      expect(simpleRedoStart[0]).toBeCloseTo(boldSimpleStart[0], 3);
      expect(elbowRedo.points[1][0]).toBeCloseTo(boldElbowPtsSnapshot[1][0], 3);

      // Change back bold -> thin restores exact thin gap immediately
      API.setSelectedElements([h.app.scene.getNonDeletedElement(rectA.id)!]);
      act(() => {
        h.app.actionManager.executeAction(
          actionChangeStrokeWidth,
          "ui",
          "thin",
        );
      });
      const simpleThinAgain = getArrowEndGlobal(
        h.app.scene.getNonDeletedElement(
          simpleArrow.id,
        ) as ExcalidrawArrowElement,
        "start",
      );
      expect(simpleThinAgain[0]).toBeCloseTo(thinSimpleStart[0], 2);
    });

    it("co-selected shape + labeled bound arrow keep updated strokeWidth/roundness, re-route immutably, and support detached arrays (#135a)", () => {
      const h = getTestHook();
      const rect = API.createElement({
        type: "rectangle",
        id: "cosel135a-rect",
        x: 0,
        y: 0,
        width: 120,
        height: 120,
        strokeWidth: STROKE_WIDTH.thin,
        roundness: null,
      });
      const arrow = API.createElement({
        type: "arrow",
        id: "cosel135a-arrow",
        x: 126,
        y: 126,
        width: 174,
        height: 174,
        strokeWidth: STROKE_WIDTH.thin,
        roundness: null,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(174, 174)],
        boundElements: [{ id: "cosel135a-label", type: "text" }],
      }) as NonDeleted<ExcalidrawArrowElement>;
      const label = API.createElement({
        type: "text",
        id: "cosel135a-label",
        x: 200,
        y: 200,
        width: 60,
        height: 20,
        fontSize: 16,
        text: "Connector",
        containerId: arrow.id,
      });

      API.updateScene({
        elements: [rect, arrow, label],
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      act(() => {
        const liveRect = h.app.scene.getNonDeletedElement(
          rect.id,
        ) as NonDeleted<ExcalidrawBindableElement>;
        const liveArrow = h.app.scene.getNonDeletedElement(
          arrow.id,
        ) as NonDeleted<ExcalidrawArrowElement>;
        bindBindingElementToFixedPoint(
          liveArrow,
          liveRect,
          "start",
          [0.5, 0.5],
          h.app.scene,
        );
        updateBoundArrow(
          liveArrow,
          h.app.scene,
          h.app.scene.getNonDeletedElementsMap(),
        );
        h.app.store.scheduleCapture();
        h.app.setState({});
      });

      const preRectRef = h.app.scene.getNonDeletedElement(rect.id)!;
      const preArrowRef = h.app.scene.getNonDeletedElement(
        arrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      const preLabelRef = h.app.scene.getNonDeletedElement(
        label.id,
      ) as ExcalidrawTextElement;
      const preArrowVersion = preArrowRef.version;
      const preArrowX = preArrowRef.x;
      const preArrowStrokeWidth = preArrowRef.strokeWidth;
      const preLabelVersion = preLabelRef.version;

      // Co-select [rect, arrow] (leaving label unselected)
      API.setSelectedElements([preRectRef, preArrowRef]);

      act(() => {
        h.app.actionManager.executeAction(
          actionChangeStrokeWidth,
          "ui",
          "bold",
        );
      });

      // Live pre-action objects must NEVER be mutated in place
      expect(preArrowRef.version).toBe(preArrowVersion);
      expect(preArrowRef.x).toBe(preArrowX);
      expect(preArrowRef.strokeWidth).toBe(preArrowStrokeWidth);
      expect(preLabelRef.version).toBe(preLabelVersion);

      const mapAfterSW = h.app.scene.getNonDeletedElementsMap();
      const rectAfterSW = mapAfterSW.get(
        rect.id,
      ) as NonDeleted<ExcalidrawBindableElement>;
      const arrowAfterSW = mapAfterSW.get(
        arrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;

      expect(rectAfterSW.strokeWidth).toBe(STROKE_WIDTH.bold);
      expect(arrowAfterSW.strokeWidth).toBe(STROKE_WIDTH.bold);
      expect(
        distanceToElement(
          rectAfterSW,
          mapAfterSW,
          getArrowEndGlobal(arrowAfterSW, "start"),
        ),
      ).toBeCloseTo(getBindingGap(rectAfterSW), 1);

      // Now change roundness on the same co-selection
      const preArrowRef2 = h.app.scene.getNonDeletedElement(
        arrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      const preArrowVersion2 = preArrowRef2.version;
      const preArrowX2 = preArrowRef2.x;
      const preLabelRef2 = h.app.scene.getNonDeletedElement(
        label.id,
      ) as ExcalidrawTextElement;
      const preLabelVersion2 = preLabelRef2.version;

      API.setSelectedElements([
        h.app.scene.getNonDeletedElement(rect.id)!,
        preArrowRef2,
      ]);
      act(() => {
        h.app.actionManager.executeAction(actionChangeRoundness, "ui", "round");
      });

      expect(preArrowRef2.version).toBe(preArrowVersion2);
      expect(preArrowRef2.x).toBe(preArrowX2);
      expect(preArrowRef2.roundness).toBeNull();
      expect(preLabelRef2.version).toBe(preLabelVersion2);

      const mapAfterRnd = h.app.scene.getNonDeletedElementsMap();
      const rectAfterRnd = mapAfterRnd.get(
        rect.id,
      ) as NonDeleted<ExcalidrawBindableElement>;
      const arrowAfterRnd = mapAfterRnd.get(
        arrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      expect(rectAfterRnd.roundness).toEqual({
        type: ROUNDNESS.ADAPTIVE_RADIUS,
      });
      expect(arrowAfterRnd.roundness).toEqual({
        type: ROUNDNESS.PROPORTIONAL_RADIUS,
      });
      expect(
        distanceToElement(
          rectAfterRnd,
          mapAfterRnd,
          getArrowEndGlobal(arrowAfterRnd, "start"),
        ),
      ).toBeCloseTo(getBindingGap(rectAfterRnd), 1);
      expect(preArrowX2 - arrowAfterRnd.x).toBeGreaterThan(5);

      // Detached custom elements array passed directly to perform()
      const detached = h.app.scene.getElementsIncludingDeleted().slice();
      const detachedRect = detached.find((e) => e.id === rect.id)!;
      const detachedArrow = detached.find(
        (e) => e.id === arrow.id,
      ) as ExcalidrawArrowElement;
      const detachedArrowXBefore = detachedArrow.x;
      const detachedRes = actionChangeRoundness.perform(
        detached,
        {
          ...h.state,
          selectedElementIds: { [detachedRect.id]: true },
        },
        "sharp",
        h.app,
      );
      expect(
        detachedRes && !("then" in detachedRes) && detachedRes.elements,
      ).toBeTruthy();
      if (detachedRes && !("then" in detachedRes) && detachedRes.elements) {
        const nextDetachedArrow = detachedRes.elements.find(
          (e) => e.id === arrow.id,
        ) as ExcalidrawArrowElement;
        expect(detachedArrow.x).toBe(detachedArrowXBefore);
        expect(nextDetachedArrow.x - detachedArrowXBefore).toBeGreaterThan(5);

        // Legacy element with `roundness: undefined` must not throw:
        // "sharp" treats undefined == null as no-op; "round" re-routes cleanly
        const sharpDetachedRect = detachedRes.elements.find(
          (e) => e.id === rect.id,
        )!;
        const legacyRect = {
          ...sharpDetachedRect,
          roundness: undefined,
        } as unknown as NonDeleted<ExcalidrawBindableElement>;
        const legacyElements = detachedRes.elements.map((e) =>
          e.id === rect.id ? legacyRect : e,
        ) as unknown as typeof detached;

        const legacySharpRes = actionChangeRoundness.perform(
          legacyElements,
          {
            ...h.state,
            selectedElementIds: { [legacyRect.id]: true },
          },
          "sharp",
          h.app,
        );
        expect(
          legacySharpRes &&
            !("then" in legacySharpRes) &&
            legacySharpRes.elements,
        ).toBeTruthy();
        if (
          legacySharpRes &&
          !("then" in legacySharpRes) &&
          legacySharpRes.elements
        ) {
          const arrowAfterLegacySharp = legacySharpRes.elements.find(
            (e) => e.id === arrow.id,
          ) as ExcalidrawArrowElement;
          expect(arrowAfterLegacySharp).toBe(nextDetachedArrow);
        }

        const legacyRoundRes = actionChangeRoundness.perform(
          legacyElements,
          {
            ...h.state,
            selectedElementIds: { [legacyRect.id]: true },
          },
          "round",
          h.app,
        );
        expect(
          legacyRoundRes &&
            !("then" in legacyRoundRes) &&
            legacyRoundRes.elements,
        ).toBeTruthy();
        if (
          legacyRoundRes &&
          !("then" in legacyRoundRes) &&
          legacyRoundRes.elements
        ) {
          const arrowAfterLegacyRound = legacyRoundRes.elements.find(
            (e) => e.id === arrow.id,
          ) as ExcalidrawArrowElement;
          expect(nextDetachedArrow.x - arrowAfterLegacyRound.x).toBeGreaterThan(
            5,
          );
        }
      }
    });
  });
});
