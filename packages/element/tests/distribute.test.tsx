import { vi } from "vitest";

import {
  LinearElementEditor,
  bindBindingElement,
  distributeElements,
  updateBoundArrow,
} from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";

import {
  distributeHorizontally,
  distributeVertically,
} from "@excalidraw/excalidraw/actions";
import { defaultLang, setLanguage } from "@excalidraw/excalidraw/i18n";
import { Excalidraw } from "@excalidraw/excalidraw";

import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { UI, Pointer, Keyboard } from "@excalidraw/excalidraw/tests/helpers/ui";
import {
  GlobalTestState,
  act,
  unmountComponent,
  render,
} from "@excalidraw/excalidraw/tests/test-utils";

import type { LocalPoint } from "@excalidraw/math";
import type {
  ExcalidrawArrowElement,
  ExcalidrawBindableElement,
  NonDeleted,
} from "@excalidraw/element/types";

const mouse = new Pointer("mouse");

// Scenario: three rectangles that will be distributed with gaps
const createAndSelectThreeRectanglesWithGap = () => {
  UI.clickTool("rectangle");
  mouse.down();
  mouse.up(100, 100);
  mouse.reset();

  UI.clickTool("rectangle");
  mouse.down(10, 10);
  mouse.up(100, 100);
  mouse.reset();

  UI.clickTool("rectangle");
  mouse.down(300, 300);
  mouse.up(100, 100);
  mouse.reset();

  // Last rectangle is selected by default
  Keyboard.withModifierKeys({ shift: true }, () => {
    mouse.click(0, 10);
    mouse.click(10, 0);
  });
};

// Scenario: three rectangles that will be distributed by their centers
const createAndSelectThreeRectanglesWithoutGap = () => {
  UI.clickTool("rectangle");
  mouse.down();
  mouse.up(100, 100);
  mouse.reset();

  UI.clickTool("rectangle");
  mouse.down(10, 10);
  mouse.up(200, 200);
  mouse.reset();

  UI.clickTool("rectangle");
  mouse.down(200, 200);
  mouse.up(100, 100);
  mouse.reset();

  // Last rectangle is selected by default
  Keyboard.withModifierKeys({ shift: true }, () => {
    mouse.click(0, 10);
    mouse.click(10, 0);
  });
};

describe("distributing", () => {
  beforeEach(async () => {
    unmountComponent();
    mouse.reset();

    await act(() => {
      return setLanguage(defaultLang);
    });
    await render(<Excalidraw handleKeyboardGlobally={true} />);
  });

  it("should distribute selected elements horizontally", async () => {
    createAndSelectThreeRectanglesWithGap();
    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(10);
    expect(API.getSelectedElements()[2].x).toEqual(300);

    API.executeAction(distributeHorizontally);

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(150);
    expect(API.getSelectedElements()[2].x).toEqual(300);
  });

  it("should distribute selected elements vertically", async () => {
    createAndSelectThreeRectanglesWithGap();
    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(10);
    expect(API.getSelectedElements()[2].y).toEqual(300);

    API.executeAction(distributeVertically);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(150);
    expect(API.getSelectedElements()[2].y).toEqual(300);
  });

  it("should distribute selected elements horizontally based on their centers", async () => {
    createAndSelectThreeRectanglesWithoutGap();
    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(10);
    expect(API.getSelectedElements()[2].x).toEqual(200);

    API.executeAction(distributeHorizontally);

    expect(API.getSelectedElements()[0].x).toEqual(0);
    expect(API.getSelectedElements()[1].x).toEqual(50);
    expect(API.getSelectedElements()[2].x).toEqual(200);
  });

  it("should distribute selected elements vertically with based on their centers", async () => {
    createAndSelectThreeRectanglesWithoutGap();
    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(10);
    expect(API.getSelectedElements()[2].y).toEqual(200);

    API.executeAction(distributeVertically);

    expect(API.getSelectedElements()[0].y).toEqual(0);
    expect(API.getSelectedElements()[1].y).toEqual(50);
    expect(API.getSelectedElements()[2].y).toEqual(200);
  });

  it("distributes 3 shapes evenly when connecting bound arrows are also selected and keeps all arrows attached in a single triggerUpdate", () => {
    const r1 = API.createElement({
      type: "rectangle",
      id: "dist-r1",
      x: 0,
      y: 100,
      width: 100,
      height: 80,
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "dist-r2",
      x: 130,
      y: 100,
      width: 100,
      height: 80,
    });
    const r3 = API.createElement({
      type: "rectangle",
      id: "dist-r3",
      x: 600,
      y: 100,
      width: 100,
      height: 80,
    });
    const a1 = API.createElement({
      type: "arrow",
      id: "dist-a1",
      x: 100,
      y: 140,
      width: 30,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(30, 0)],
    }) as NonDeleted<ExcalidrawArrowElement>;
    const a2 = API.createElement({
      type: "arrow",
      id: "dist-a2",
      x: 230,
      y: 140,
      width: 370,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(370, 0)],
    }) as NonDeleted<ExcalidrawArrowElement>;

    API.setElements([r1, r2, r3, a1, a2]);
    const h = GlobalTestState.interactiveCanvas.ownerDocument.defaultView!.h;
    const scene = h.scene;

    const bind = (arrowId: string, startId: string, endId: string) => {
      const arrowEl = scene.getNonDeletedElement(
        arrowId,
      ) as NonDeleted<ExcalidrawArrowElement>;
      bindBindingElement(
        arrowEl,
        scene.getNonDeletedElement(
          startId,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        scene,
        h.state.zoom,
      );
      bindBindingElement(
        arrowEl,
        scene.getNonDeletedElement(
          endId,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        scene,
        h.state.zoom,
      );
      updateBoundArrow(arrowEl, scene, scene.getNonDeletedElementsMap());
    };

    act(() => {
      bind(a1.id, r1.id, r2.id);
      bind(a2.id, r2.id, r3.id);
    });

    API.setSelectedElements([
      scene.getNonDeletedElement(r1.id)!,
      scene.getNonDeletedElement(r2.id)!,
      scene.getNonDeletedElement(r3.id)!,
      scene.getNonDeletedElement(a1.id)!,
      scene.getNonDeletedElement(a2.id)!,
    ]);

    const triggerSpy = vi.spyOn(scene, "triggerUpdate");
    act(() => {
      distributeElements(
        scene.getSelectedElements(h.state),
        scene.getNonDeletedElementsMap(),
        { space: "between", axis: "x" },
        h.state,
        scene,
      );
    });
    expect(triggerSpy).toHaveBeenCalledTimes(1);
    triggerSpy.mockRestore();

    // Shapes must distribute evenly at x = 0, 300, 600 (not distorted by arrows!)
    const r1After = scene.getNonDeletedElement(r1.id)!;
    const r2After = scene.getNonDeletedElement(r2.id)!;
    const r3After = scene.getNonDeletedElement(r3.id)!;
    expect(r1After.x).toBe(0);
    expect(r2After.x).toBe(300);
    expect(r3After.x).toBe(600);

    const elementsMap = scene.getNonDeletedElementsMap();
    const expectNear = (
      pt: readonly [number, number],
      rect: { x: number; y: number; width: number; height: number },
    ) => {
      const dx = Math.max(rect.x - pt[0], 0, pt[0] - (rect.x + rect.width));
      const dy = Math.max(rect.y - pt[1], 0, pt[1] - (rect.y + rect.height));
      expect(Math.hypot(dx, dy)).toBeLessThanOrEqual(25);
    };

    for (const [arrowId, startEl, endEl] of [
      [a1.id, r1After, r2After],
      [a2.id, r2After, r3After],
    ] as const) {
      const arrowAfter = scene.getNonDeletedElement(
        arrowId,
      ) as NonDeleted<ExcalidrawArrowElement>;
      expect(arrowAfter.startBinding?.elementId).toBe(startEl.id);
      expect(arrowAfter.endBinding?.elementId).toBe(endEl.id);
      const startPt = LinearElementEditor.getPointAtIndexGlobalCoordinates(
        arrowAfter,
        0,
        elementsMap,
      );
      const endPt = LinearElementEditor.getPointAtIndexGlobalCoordinates(
        arrowAfter,
        -1,
        elementsMap,
      );
      expectNear(startPt, startEl);
      expectNear(endPt, endEl);
    }
  });

  it("distributes overlapping shapes by centers (step < 0) without detaching selected connecting bound arrows", () => {
    const r1 = API.createElement({
      type: "rectangle",
      id: "center-dist-r1",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "center-dist-r2",
      x: 10,
      y: 0,
      width: 200,
      height: 100,
    });
    const r3 = API.createElement({
      type: "rectangle",
      id: "center-dist-r3",
      x: 200,
      y: 0,
      width: 100,
      height: 100,
    });
    const arrow = API.createElement({
      type: "arrow",
      id: "center-dist-arrow",
      x: 50,
      y: 50,
      width: 200,
      height: 0,
      points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(200, 0)],
    }) as NonDeleted<ExcalidrawArrowElement>;

    API.setElements([r1, r2, r3, arrow]);
    const h = GlobalTestState.interactiveCanvas.ownerDocument.defaultView!.h;
    const scene = h.scene;

    act(() => {
      const arrowEl = scene.getNonDeletedElement(
        arrow.id,
      ) as NonDeleted<ExcalidrawArrowElement>;
      bindBindingElement(
        arrowEl,
        scene.getNonDeletedElement(
          r2.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "start",
        scene,
        h.state.zoom,
      );
      bindBindingElement(
        arrowEl,
        scene.getNonDeletedElement(
          r3.id,
        ) as NonDeleted<ExcalidrawBindableElement>,
        "orbit",
        "end",
        scene,
        h.state.zoom,
      );
      updateBoundArrow(arrowEl, scene, scene.getNonDeletedElementsMap());
    });

    API.setSelectedElements([
      scene.getNonDeletedElement(r1.id)!,
      scene.getNonDeletedElement(r2.id)!,
      scene.getNonDeletedElement(r3.id)!,
      scene.getNonDeletedElement(arrow.id)!,
    ]);

    const triggerSpy = vi.spyOn(scene, "triggerUpdate");
    act(() => {
      distributeElements(
        scene.getSelectedElements(h.state),
        scene.getNonDeletedElementsMap(),
        { space: "between", axis: "x" },
        h.state,
        scene,
      );
    });
    expect(triggerSpy).toHaveBeenCalledTimes(1);
    triggerSpy.mockRestore();

    // Matches center distribution without arrows: r1.x = 0, r2.x = 50, r3.x = 200
    expect(scene.getNonDeletedElement(r1.id)!.x).toBe(0);
    expect(scene.getNonDeletedElement(r2.id)!.x).toBe(50);
    expect(scene.getNonDeletedElement(r3.id)!.x).toBe(200);
    const arrowAfter = scene.getNonDeletedElement(
      arrow.id,
    ) as NonDeleted<ExcalidrawArrowElement>;
    expect(arrowAfter.startBinding?.elementId).toBe(r2.id);
    expect(arrowAfter.endBinding?.elementId).toBe(r3.id);
  });
});
