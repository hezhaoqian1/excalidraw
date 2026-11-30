import { act, fireEvent, queryByTestId, waitFor } from "@testing-library/react";

import {
  ARROW_TYPE,
  COLOR_PALETTE,
  DEFAULT_ELEMENT_BACKGROUND_PICKS,
  FREEDRAW_STROKE_WIDTH,
  FONT_FAMILY,
  STROKE_WIDTH,
} from "@excalidraw/common";
import {
  CaptureUpdateAction,
  distanceToElement,
  getBindingGap,
  LinearElementEditor,
  redrawTextBoundingBox,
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
  });
});
