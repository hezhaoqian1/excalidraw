import { vi } from "vitest";
import { ORIG_ID } from "@excalidraw/common";
import {
  CaptureUpdateAction,
  LinearElementEditor,
  updateElbowArrowPoints,
} from "@excalidraw/element";
import { pointFrom } from "@excalidraw/math";

import type { LocalPoint } from "@excalidraw/math";
import type {
  ExcalidrawArrowElement,
  ExcalidrawElbowArrowElement,
  ExcalidrawLinearElement,
  FixedPointBinding,
  NonDeleted,
} from "@excalidraw/element/types";

import { Excalidraw } from "../index";
import { prepareElementsForExport } from "../data";
import { API } from "../tests/helpers/api";
import {
  act,
  assertElements,
  getCloneByOrigId,
  render,
} from "../tests/test-utils";

import { actionDuplicateSelection } from "./actionDuplicateSelection";

const { h } = window;

describe("actionDuplicateSelection", () => {
  beforeEach(async () => {
    await render(<Excalidraw />);
  });

  describe("duplicating frames", () => {
    it("frame selected only", async () => {
      const frame = API.createElement({
        type: "frame",
      });

      const rectangle = API.createElement({
        type: "rectangle",
        frameId: frame.id,
      });

      API.setElements([frame, rectangle]);
      API.setSelectedElements([frame]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: frame.id },
        { id: rectangle.id, frameId: frame.id },
        { [ORIG_ID]: rectangle.id, frameId: getCloneByOrigId(frame.id)?.id },
        { [ORIG_ID]: frame.id, selected: true },
      ]);
    });

    it("frame selected only (with text container)", async () => {
      const frame = API.createElement({
        type: "frame",
      });

      const [rectangle, text] = API.createTextContainer({ frameId: frame.id });

      API.setElements([frame, rectangle, text]);
      API.setSelectedElements([frame]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: frame.id },
        { id: rectangle.id, frameId: frame.id },
        { id: text.id, containerId: rectangle.id, frameId: frame.id },
        { [ORIG_ID]: rectangle.id, frameId: getCloneByOrigId(frame.id)?.id },
        {
          [ORIG_ID]: text.id,
          containerId: getCloneByOrigId(rectangle.id)?.id,
          frameId: getCloneByOrigId(frame.id)?.id,
        },
        { [ORIG_ID]: frame.id, selected: true },
      ]);
    });

    it("frame + text container selected (order A)", async () => {
      const frame = API.createElement({
        type: "frame",
      });

      const [rectangle, text] = API.createTextContainer({ frameId: frame.id });

      API.setElements([frame, rectangle, text]);
      API.setSelectedElements([frame, rectangle]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: frame.id },
        { id: rectangle.id, frameId: frame.id },
        { id: text.id, containerId: rectangle.id, frameId: frame.id },
        {
          [ORIG_ID]: rectangle.id,
          frameId: getCloneByOrigId(frame.id)?.id,
        },
        {
          [ORIG_ID]: text.id,
          containerId: getCloneByOrigId(rectangle.id)?.id,
          frameId: getCloneByOrigId(frame.id)?.id,
        },
        {
          [ORIG_ID]: frame.id,
          selected: true,
        },
      ]);
    });

    it("frame + text container selected (order B)", async () => {
      const frame = API.createElement({
        type: "frame",
      });

      const [rectangle, text] = API.createTextContainer({ frameId: frame.id });

      API.setElements([text, rectangle, frame]);
      API.setSelectedElements([rectangle, frame]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: rectangle.id, frameId: frame.id },
        { id: text.id, containerId: rectangle.id, frameId: frame.id },
        { id: frame.id },
        {
          type: "rectangle",
          [ORIG_ID]: `${rectangle.id}`,
        },
        {
          [ORIG_ID]: `${text.id}`,
          type: "text",
          containerId: getCloneByOrigId(rectangle.id)?.id,
          frameId: getCloneByOrigId(frame.id)?.id,
        },
        { [ORIG_ID]: `${frame.id}`, type: "frame", selected: true },
      ]);
    });
  });

  describe("duplicating frame children", () => {
    it("frame child selected", () => {
      const frame = API.createElement({
        type: "frame",
      });

      const rectangle = API.createElement({
        type: "rectangle",
        frameId: frame.id,
      });

      API.setElements([frame, rectangle]);
      API.setSelectedElements([rectangle]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: frame.id },
        { id: rectangle.id, frameId: frame.id },
        { [ORIG_ID]: rectangle.id, frameId: frame.id, selected: true },
      ]);
    });

    it("frame text container selected (rectangle selected)", () => {
      const frame = API.createElement({
        type: "frame",
      });

      const [rectangle, text] = API.createTextContainer({ frameId: frame.id });

      API.setElements([frame, rectangle, text]);
      API.setSelectedElements([rectangle]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: frame.id },
        { id: rectangle.id, frameId: frame.id },
        { id: text.id, containerId: rectangle.id, frameId: frame.id },
        { [ORIG_ID]: rectangle.id, frameId: frame.id, selected: true },
        {
          [ORIG_ID]: text.id,
          containerId: getCloneByOrigId(rectangle.id).id,
          frameId: frame.id,
        },
      ]);
    });

    it("frame bound text selected (container not selected)", () => {
      const frame = API.createElement({
        type: "frame",
      });

      const [rectangle, text] = API.createTextContainer({ frameId: frame.id });

      API.setElements([frame, rectangle, text]);
      API.setSelectedElements([text]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: frame.id },
        { id: rectangle.id, frameId: frame.id },
        { id: text.id, containerId: rectangle.id, frameId: frame.id },
        { [ORIG_ID]: rectangle.id, frameId: frame.id, selected: true },
        {
          [ORIG_ID]: text.id,
          containerId: getCloneByOrigId(rectangle.id).id,
          frameId: frame.id,
        },
      ]);
    });

    it("frame text container selected (text not exists)", () => {
      const frame = API.createElement({
        type: "frame",
      });

      const [rectangle] = API.createTextContainer({ frameId: frame.id });

      API.setElements([frame, rectangle]);
      API.setSelectedElements([rectangle]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: frame.id },
        { id: rectangle.id, frameId: frame.id },
        { [ORIG_ID]: rectangle.id, frameId: frame.id, selected: true },
      ]);
    });

    // shouldn't happen
    it("frame bound text selected (container not exists)", () => {
      const frame = API.createElement({
        type: "frame",
      });

      const [, text] = API.createTextContainer({ frameId: frame.id });

      API.setElements([frame, text]);
      API.setSelectedElements([text]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: frame.id },
        { id: text.id, frameId: frame.id },
        { [ORIG_ID]: text.id, frameId: frame.id, selected: true },
      ]);
    });

    it("frame bound container selected (text has no frameId)", () => {
      const frame = API.createElement({
        type: "frame",
      });

      const [rectangle, text] = API.createTextContainer({
        frameId: frame.id,
        label: { frameId: null },
      });

      API.setElements([frame, rectangle, text]);
      API.setSelectedElements([rectangle]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: frame.id },
        { id: rectangle.id, frameId: frame.id },
        { id: text.id, containerId: rectangle.id },
        { [ORIG_ID]: rectangle.id, frameId: frame.id, selected: true },
        {
          [ORIG_ID]: text.id,
          containerId: getCloneByOrigId(rectangle.id).id,
        },
      ]);
    });
  });

  describe("duplicating multiple frames", () => {
    it("multiple frames selected (no children)", () => {
      const frame1 = API.createElement({
        type: "frame",
      });

      const rect1 = API.createElement({
        type: "rectangle",
        frameId: frame1.id,
      });

      const frame2 = API.createElement({
        type: "frame",
      });

      const rect2 = API.createElement({
        type: "rectangle",
        frameId: frame2.id,
      });

      const ellipse = API.createElement({
        type: "ellipse",
      });

      API.setElements([rect1, frame1, ellipse, rect2, frame2]);
      API.setSelectedElements([frame1, frame2]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: rect1.id, frameId: frame1.id },
        { id: frame1.id },
        { [ORIG_ID]: rect1.id, frameId: getCloneByOrigId(frame1.id)?.id },
        { [ORIG_ID]: frame1.id, selected: true },
        { id: ellipse.id },
        { id: rect2.id, frameId: frame2.id },
        { id: frame2.id },
        { [ORIG_ID]: rect2.id, frameId: getCloneByOrigId(frame2.id)?.id },
        { [ORIG_ID]: frame2.id, selected: true },
      ]);
    });

    it("multiple frames selected (no children) + unrelated element", () => {
      const frame1 = API.createElement({
        type: "frame",
      });

      const rect1 = API.createElement({
        type: "rectangle",
        frameId: frame1.id,
      });

      const frame2 = API.createElement({
        type: "frame",
      });

      const rect2 = API.createElement({
        type: "rectangle",
        frameId: frame2.id,
      });

      const ellipse = API.createElement({
        type: "ellipse",
      });

      API.setElements([rect1, frame1, ellipse, rect2, frame2]);
      API.setSelectedElements([frame1, ellipse, frame2]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: rect1.id, frameId: frame1.id },
        { id: frame1.id },
        { [ORIG_ID]: rect1.id, frameId: getCloneByOrigId(frame1.id)?.id },
        { [ORIG_ID]: frame1.id, selected: true },
        { id: ellipse.id },
        { [ORIG_ID]: ellipse.id, selected: true },
        { id: rect2.id, frameId: frame2.id },
        { id: frame2.id },
        { [ORIG_ID]: rect2.id, frameId: getCloneByOrigId(frame2.id)?.id },
        { [ORIG_ID]: frame2.id, selected: true },
      ]);
    });
  });

  describe("duplicating containers/bound elements", () => {
    it("labeled arrow (arrow selected)", () => {
      const [arrow, text] = API.createLabeledArrow();

      API.setElements([arrow, text]);
      API.setSelectedElements([arrow]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: arrow.id },
        { id: text.id, containerId: arrow.id },
        { [ORIG_ID]: arrow.id, selected: true },
        { [ORIG_ID]: text.id, containerId: getCloneByOrigId(arrow.id)?.id },
      ]);
    });

    // shouldn't happen
    it("labeled arrow (text selected)", () => {
      const [arrow, text] = API.createLabeledArrow();

      API.setElements([arrow, text]);
      API.setSelectedElements([text]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: arrow.id },
        { id: text.id, containerId: arrow.id },
        { [ORIG_ID]: arrow.id, selected: true },
        { [ORIG_ID]: text.id, containerId: getCloneByOrigId(arrow.id)?.id },
      ]);
    });
  });

  describe("duplicating groups", () => {
    it("duplicate group containing frame (children don't have groupIds set)", () => {
      const frame = API.createElement({
        type: "frame",
        groupIds: ["A"],
      });

      const [rectangle, text] = API.createTextContainer({
        frameId: frame.id,
      });

      const ellipse = API.createElement({
        type: "ellipse",
        groupIds: ["A"],
      });

      API.setElements([rectangle, text, frame, ellipse]);
      API.setSelectedElements([frame, ellipse]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: rectangle.id, frameId: frame.id },
        { id: text.id, frameId: frame.id },
        { id: frame.id },
        { id: ellipse.id },
        { [ORIG_ID]: rectangle.id, frameId: getCloneByOrigId(frame.id)?.id },
        { [ORIG_ID]: text.id, frameId: getCloneByOrigId(frame.id)?.id },
        { [ORIG_ID]: frame.id, selected: true },
        { [ORIG_ID]: ellipse.id, selected: true },
      ]);
    });

    it("duplicate group containing frame (children have groupIds)", () => {
      const frame = API.createElement({
        type: "frame",
        groupIds: ["A"],
      });

      const [rectangle, text] = API.createTextContainer({
        frameId: frame.id,
        groupIds: ["A"],
      });

      const ellipse = API.createElement({
        type: "ellipse",
        groupIds: ["A"],
      });

      API.setElements([rectangle, text, frame, ellipse]);
      API.setSelectedElements([frame, ellipse]);

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: rectangle.id, frameId: frame.id },
        { id: text.id, frameId: frame.id },
        { id: frame.id },
        { id: ellipse.id },
        {
          [ORIG_ID]: rectangle.id,
          frameId: getCloneByOrigId(frame.id)?.id,
          // FIXME shouldn't be selected (in selectGroupsForSelectedElements)
          selected: true,
        },
        {
          [ORIG_ID]: text.id,
          frameId: getCloneByOrigId(frame.id)?.id,
          // FIXME shouldn't be selected (in selectGroupsForSelectedElements)
          selected: true,
        },
        { [ORIG_ID]: frame.id, selected: true },
        { [ORIG_ID]: ellipse.id, selected: true },
      ]);
    });

    it("duplicating element nested in group", () => {
      const ellipse = API.createElement({
        type: "ellipse",
        groupIds: ["B"],
      });
      const rect1 = API.createElement({
        type: "rectangle",
        groupIds: ["A", "B"],
      });
      const rect2 = API.createElement({
        type: "rectangle",
        groupIds: ["A", "B"],
      });

      API.setElements([ellipse, rect1, rect2]);
      API.setSelectedElements([ellipse], "B");

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      assertElements(h.elements, [
        { id: ellipse.id },
        { [ORIG_ID]: ellipse.id, groupIds: ["B"], selected: true },
        { id: rect1.id, groupIds: ["A", "B"] },
        { id: rect2.id, groupIds: ["A", "B"] },
      ]);
    });
  });

  describe("duplicating points in linear element editor (#69)", () => {
    it("is a safe no-op with zero version bump or Undo entry for elbow arrows and empty selectedPointsIndices (#69)", () => {
      const r1 = API.createElement({
        type: "rectangle",
        id: "dp-e-r1",
        x: 0,
        y: 0,
        width: 80,
        height: 60,
        boundElements: [{ id: "dp-elbow", type: "arrow" }],
      });
      const r2 = API.createElement({
        type: "rectangle",
        id: "dp-e-r2",
        x: 240,
        y: 120,
        width: 80,
        height: 60,
        boundElements: [{ id: "dp-elbow", type: "arrow" }],
      });
      const elbow = API.createElement({
        type: "arrow",
        id: "dp-elbow",
        elbowed: true,
        x: 86,
        y: 30,
        width: 148,
        height: 120,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(148, 120)],
        startBinding: {
          elementId: "dp-e-r1",
          fixedPoint: [1.075, 0.5001],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: {
          elementId: "dp-e-r2",
          fixedPoint: [-0.075, 0.5001],
          mode: "orbit",
        } as FixedPointBinding,
      });
      const plainLine = API.createElement({
        type: "line",
        id: "dp-plain-line",
        x: 0,
        y: 300,
        width: 100,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
      });

      API.updateScene({
        elements: [r1, r2, elbow, plainLine],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      act(() => {
        const liveElbow = h.scene.getNonDeletedElement(
          "dp-elbow",
        ) as ExcalidrawElbowArrowElement;
        h.scene.mutateElement(
          liveElbow,
          updateElbowArrowPoints(
            liveElbow,
            h.scene.getNonDeletedElementsMap(),
            {
              points: liveElbow.points,
            },
          ),
        );
      });
      API.updateScene({
        elements: h.scene.getElementsIncludingDeleted(),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const liveElbow = h.scene.getNonDeletedElement(
        "dp-elbow",
      ) as NonDeleted<ExcalidrawElbowArrowElement>;
      const elbowVersionBefore = liveElbow.version;
      const elbowPointsBefore = liveElbow.points.map((p) => [...p]);
      const undoLenBefore = API.getUndoStack().length;

      // Attempt Ctrl+D on elbow arrow endpoint while editing
      const elbowEditor = new LinearElementEditor(
        liveElbow,
        h.scene.getNonDeletedElementsMap(),
      );
      API.setAppState({
        selectedElementIds: { "dp-elbow": true },
        selectedLinearElement: {
          ...elbowEditor,
          isEditing: true,
          selectedPointsIndices: [liveElbow.points.length - 1],
        },
      });
      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      const elbowAfter = h.scene.getNonDeletedElement(
        "dp-elbow",
      ) as ExcalidrawElbowArrowElement;
      expect(elbowAfter.version).toBe(elbowVersionBefore);
      expect(elbowAfter.points).toEqual(elbowPointsBefore);
      expect(elbowAfter.endBinding?.elementId).toBe("dp-e-r2");
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // Attempt Ctrl+D on plain line with empty selectedPointsIndices
      const liveLine = h.scene.getNonDeletedElement(
        "dp-plain-line",
      ) as NonDeleted<ExcalidrawLinearElement>;
      const lineVersionBefore = liveLine.version;
      const lineEditor = new LinearElementEditor(
        liveLine,
        h.scene.getNonDeletedElementsMap(),
      );
      API.setAppState({
        selectedElementIds: { "dp-plain-line": true },
        selectedLinearElement: {
          ...lineEditor,
          isEditing: true,
          selectedPointsIndices: [],
        },
      });
      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      expect(h.scene.getNonDeletedElement("dp-plain-line")!.version).toBe(
        lineVersionBefore,
      );
      expect(API.getUndoStack().length).toBe(undoLenBefore);
    });

    it("duplicating the bound end point of a non-elbow arrow unbinds endBinding, updates target, batches triggerUpdate, and supports clean Undo (#69)", () => {
      const r1 = API.createElement({
        type: "rectangle",
        id: "dp-a-r1",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        boundElements: [{ id: "dp-arrow", type: "arrow" }],
      });
      const r2 = API.createElement({
        type: "rectangle",
        id: "dp-a-r2",
        x: 300,
        y: 0,
        width: 100,
        height: 80,
        boundElements: [{ id: "dp-arrow", type: "arrow" }],
      });
      const arrow = API.createElement({
        type: "arrow",
        id: "dp-arrow",
        x: 106,
        y: 40,
        width: 188,
        height: 0,
        points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(188, 0)],
        startBinding: {
          elementId: "dp-a-r1",
          fixedPoint: [1, 0.5],
          mode: "orbit",
        } as FixedPointBinding,
        endBinding: {
          elementId: "dp-a-r2",
          fixedPoint: [0, 0.5],
          mode: "orbit",
        } as FixedPointBinding,
        boundElements: [{ id: "dp-label", type: "text" }],
      });
      const label = API.createElement({
        type: "text",
        id: "dp-label",
        containerId: "dp-arrow",
        x: 170,
        y: 28,
        width: 60,
        height: 25,
        text: "arrow label text",
      });

      API.updateScene({
        elements: [r1, r2, arrow, label],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const liveArrow = h.scene.getNonDeletedElement(
        "dp-arrow",
      ) as NonDeleted<ExcalidrawArrowElement>;
      const editor = new LinearElementEditor(
        liveArrow,
        h.scene.getNonDeletedElementsMap(),
      );
      API.setAppState({
        selectedElementIds: { "dp-arrow": true },
        selectedLinearElement: {
          ...editor,
          isEditing: true,
          selectedPointsIndices: [1],
        },
      });

      const triggerSpy = vi.spyOn(h.scene, "triggerUpdate");
      triggerSpy.mockClear();

      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      // 1 triggerUpdate from duplicateSelectedPoints + at most 1 from ActionManager commit
      expect(triggerSpy.mock.calls.length).toBeLessThanOrEqual(2);
      triggerSpy.mockRestore();

      const afterArrow = h.scene.getNonDeletedElement(
        "dp-arrow",
      ) as ExcalidrawArrowElement;
      const afterR1 = h.scene.getNonDeletedElement("dp-a-r1")!;
      const afterR2 = h.scene.getNonDeletedElement("dp-a-r2")!;

      expect(afterArrow.points).toHaveLength(3);
      expect(afterArrow.startBinding?.elementId).toBe("dp-a-r1");
      expect(afterArrow.endBinding).toBeNull();
      expect(afterR1.boundElements).toEqual([
        { id: "dp-arrow", type: "arrow" },
      ]);
      expect(afterR2.boundElements ?? []).toEqual([]);

      // Undo cleanly restores 2-point arrow & symmetric endBinding onto r2
      API.executeAction(h.app.actionManager.actions.undo);
      const undoneArrow = h.scene.getNonDeletedElement(
        "dp-arrow",
      ) as ExcalidrawArrowElement;
      const undoneR2 = h.scene.getNonDeletedElement("dp-a-r2")!;
      expect(undoneArrow.points).toHaveLength(2);
      expect(undoneArrow.endBinding?.elementId).toBe("dp-a-r2");
      expect(undoneR2.boundElements).toEqual([
        { id: "dp-arrow", type: "arrow" },
      ]);
    });

    it("duplicating closing vertex or box-selected [0, last] on a closed polygon preserves polygon closure (#69)", () => {
      const makeTriangle = (id: string) =>
        API.createElement({
          type: "line",
          id,
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          polygon: true,
          points: [
            pointFrom<LocalPoint>(0, 0),
            pointFrom<LocalPoint>(100, 0),
            pointFrom<LocalPoint>(50, 100),
            pointFrom<LocalPoint>(0, 0),
          ],
        });

      // Subcase A: selecting closing vertex [3] only
      const triA = makeTriangle("dp-tri-a");
      API.setElements([triA]);
      API.setAppState({
        selectedElementIds: { "dp-tri-a": true },
        selectedLinearElement: {
          ...new LinearElementEditor(triA, h.scene.getNonDeletedElementsMap()),
          isEditing: true,
          selectedPointsIndices: [3],
        },
      });
      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });
      const afterA = h.scene.getNonDeletedElement(
        "dp-tri-a",
      ) as ExcalidrawLinearElement;
      expect(afterA.points).toEqual([
        pointFrom<LocalPoint>(0, 0),
        pointFrom<LocalPoint>(50, 0),
        pointFrom<LocalPoint>(100, 0),
        pointFrom<LocalPoint>(50, 100),
        pointFrom<LocalPoint>(0, 0),
      ]);
      expect(h.state.selectedLinearElement?.selectedPointsIndices).toEqual([1]);

      // Subcase B: box-selecting closing vertex selects BOTH [0, 3] -> deduplicates to 1 midpoint
      const triB = makeTriangle("dp-tri-b");
      API.setElements([triB]);
      API.setAppState({
        selectedElementIds: { "dp-tri-b": true },
        selectedLinearElement: {
          ...new LinearElementEditor(triB, h.scene.getNonDeletedElementsMap()),
          isEditing: true,
          selectedPointsIndices: [0, 3],
        },
      });
      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });
      const afterB = h.scene.getNonDeletedElement(
        "dp-tri-b",
      ) as ExcalidrawLinearElement;
      expect(afterB.points).toHaveLength(5);
      expect(afterB.points[0]).toEqual(afterB.points[afterB.points.length - 1]);

      // Subcase C: selecting all vertices [0, 1, 2, 3] subdivides all 3 edges cleanly into a closed hexagon
      const triC = makeTriangle("dp-tri-c");
      API.setElements([triC]);
      API.setAppState({
        selectedElementIds: { "dp-tri-c": true },
        selectedLinearElement: {
          ...new LinearElementEditor(triC, h.scene.getNonDeletedElementsMap()),
          isEditing: true,
          selectedPointsIndices: [0, 1, 2, 3],
        },
      });
      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });
      const afterC = h.scene.getNonDeletedElement(
        "dp-tri-c",
      ) as ExcalidrawLinearElement;
      expect(afterC.points).toHaveLength(7);
      expect(afterC.points[0]).toEqual(afterC.points[afterC.points.length - 1]);
    });

    it("is a safe no-op during active Alt-preview (lastUncommittedPoint) on bound arrows and closed polygons (#69)", () => {
      // 1. Bound non-elbow arrow with active Alt-preview [P0, P1, P_unc]
      const r2 = API.createElement({
        type: "rectangle",
        id: "dp-alt-r2",
        x: 300,
        y: 0,
        width: 100,
        height: 80,
        boundElements: [{ id: "dp-alt-arrow", type: "arrow" }],
      });
      const pUnc = pointFrom<LocalPoint>(250, 90);
      const arrow = API.createElement({
        type: "arrow",
        id: "dp-alt-arrow",
        x: 106,
        y: 40,
        width: 250,
        height: 90,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(188, 0),
          pUnc,
        ],
        endBinding: {
          elementId: "dp-alt-r2",
          fixedPoint: [0, 0.5],
          mode: "orbit",
        } as FixedPointBinding,
      });

      API.updateScene({
        elements: [r2, arrow],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const liveArrow = h.scene.getNonDeletedElement(
        "dp-alt-arrow",
      ) as NonDeleted<ExcalidrawArrowElement>;
      const arrowVersionBefore = liveArrow.version;
      const arrowPointsBefore = liveArrow.points.map((p) => [...p]);
      const undoLenBefore = API.getUndoStack().length;

      API.setAppState({
        selectedElementIds: { "dp-alt-arrow": true },
        selectedLinearElement: {
          ...new LinearElementEditor(
            liveArrow,
            h.scene.getNonDeletedElementsMap(),
          ),
          isEditing: true,
          selectedPointsIndices: [2],
          lastUncommittedPoint: liveArrow.points[2],
        },
      });
      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      const afterArrow = h.scene.getNonDeletedElement(
        "dp-alt-arrow",
      ) as ExcalidrawArrowElement;
      expect(afterArrow.version).toBe(arrowVersionBefore);
      expect(afterArrow.points).toEqual(arrowPointsBefore);
      expect(afterArrow.endBinding?.elementId).toBe("dp-alt-r2");
      expect(API.getUndoStack().length).toBe(undoLenBefore);

      // 2. Closed polygon with active Alt-preview [P_unc(0,0), B, C, A, P_unc(0,0)] (normalized)
      const polyUnc = pointFrom<LocalPoint>(0, 0);
      const poly = API.createElement({
        type: "line",
        id: "dp-alt-poly",
        x: 40,
        y: 240,
        width: 100,
        height: 100,
        polygon: true,
        points: [
          pointFrom<LocalPoint>(0, 0),
          pointFrom<LocalPoint>(60, -40),
          pointFrom<LocalPoint>(10, 60),
          pointFrom<LocalPoint>(-40, -40),
          polyUnc,
        ],
      });
      API.updateScene({
        elements: [poly],
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });

      const livePoly = h.scene.getNonDeletedElement(
        "dp-alt-poly",
      ) as NonDeleted<ExcalidrawLinearElement>;
      const polyVersionBefore = livePoly.version;
      const polyPointsBefore = livePoly.points.map((p) => [...p]);
      const polyUndoBefore = API.getUndoStack().length;

      API.setAppState({
        selectedElementIds: { "dp-alt-poly": true },
        selectedLinearElement: {
          ...new LinearElementEditor(
            livePoly,
            h.scene.getNonDeletedElementsMap(),
          ),
          isEditing: true,
          selectedPointsIndices: [4],
          lastUncommittedPoint: livePoly.points[4],
        },
      });
      act(() => {
        h.app.actionManager.executeAction(actionDuplicateSelection);
      });

      const afterPoly = h.scene.getNonDeletedElement(
        "dp-alt-poly",
      ) as ExcalidrawLinearElement;
      expect(afterPoly.version).toBe(polyVersionBefore);
      expect(afterPoly.points).toEqual(polyPointsBefore);
      expect(API.getUndoStack().length).toBe(polyUndoBefore);
    });
  });

  describe("framed arrow labels & deleted tombstones (#82)", () => {
    it("duplicates framed arrow frameId:null labels adjacently, skips tombstones, and exports multi-selection cleanly", () => {
      const consoleErrorSpy = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      try {
        // Case 1: Ungrouped frame with [arrow, label(frameId:null), deletedChild, frame]
        // (label appears BEFORE frame in elements array)
        const frame1 = API.createElement({
          type: "frame",
          id: "dup82-f1",
          x: 0,
          y: 0,
          width: 300,
          height: 200,
        });
        const arrow1 = API.createElement({
          type: "arrow",
          id: "dup82-a1",
          x: 40,
          y: 80,
          width: 120,
          height: 0,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
          frameId: frame1.id,
          boundElements: [{ id: "dup82-t1", type: "text" }],
        });
        const label1 = API.createElement({
          type: "text",
          id: "dup82-t1",
          x: 80,
          y: 70,
          width: 40,
          height: 20,
          text: "lbl1",
          containerId: arrow1.id,
          frameId: null,
        });
        const deletedChild1 = API.createElement({
          type: "rectangle",
          id: "dup82-del-child1",
          x: 20,
          y: 20,
          width: 40,
          height: 40,
          frameId: frame1.id,
          isDeleted: true,
        });
        const externalRect = API.createElement({
          type: "rectangle",
          id: "dup82-ext",
          x: 400,
          y: 0,
          width: 60,
          height: 60,
        });

        API.setElements([arrow1, label1, deletedChild1, frame1, externalRect]);
        API.setSelectedElements([frame1]);

        // prepareElementsForExport on multi-selection [frame1, externalRect] includes label1 and skips deletedChild1
        const { exportedElements } = prepareElementsForExport(
          h.elements,
          {
            selectedElementIds: { [frame1.id]: true, [externalRect.id]: true },
          },
          true,
        );
        expect(exportedElements.map((el) => el.id)).toEqual([
          arrow1.id,
          label1.id,
          frame1.id,
          externalRect.id,
        ]);

        // Duplicate ungrouped frame1
        act(() => {
          h.app.actionManager.executeAction(actionDuplicateSelection);
        });

        const frame1Dup = getCloneByOrigId(frame1.id)!;
        const arrow1Dup = getCloneByOrigId(arrow1.id)!;
        const label1Dup = getCloneByOrigId(label1.id)!;
        expect(frame1Dup).toBeDefined();
        expect(arrow1Dup).toBeDefined();
        expect(label1Dup).toBeDefined();
        expect(getCloneByOrigId(deletedChild1.id, true)).toBeNull();
        expect(arrow1Dup.frameId).toBe(frame1Dup.id);
        expect(label1Dup.frameId).toBeNull();
        expect("containerId" in label1Dup ? label1Dup.containerId : null).toBe(
          arrow1Dup.id,
        );
        expect(arrow1Dup.boundElements).toEqual([
          { id: label1Dup.id, type: "text" },
        ]);

        // Verify [arrow1Dup, label1Dup, frame1Dup] are contiguous and outside original frame1
        const idsAfter1 = h.elements.map((el) => el.id);
        const f1Idx = idsAfter1.indexOf(frame1.id);
        const a1DupIdx = idsAfter1.indexOf(arrow1Dup.id);
        const t1DupIdx = idsAfter1.indexOf(label1Dup.id);
        const f1DupIdx = idsAfter1.indexOf(frame1Dup.id);
        expect(a1DupIdx).toBeGreaterThan(f1Idx);
        expect(t1DupIdx).toBe(a1DupIdx + 1);
        expect(f1DupIdx).toBe(t1DupIdx + 1);

        // Case 2: Grouped frame [frame2(G), partner(G)] with arrow2 + label2(frameId:null) AFTER frame2,
        // deleted frame child, deleted group sibling, and false entry in selectedGroupIds
        const frame2 = API.createElement({
          type: "frame",
          id: "dup82-f2",
          x: 0,
          y: 300,
          width: 300,
          height: 200,
          groupIds: ["dup82-g"],
        });
        const arrow2 = API.createElement({
          type: "arrow",
          id: "dup82-a2",
          x: 40,
          y: 380,
          width: 120,
          height: 0,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(120, 0)],
          frameId: frame2.id,
          boundElements: [{ id: "dup82-t2", type: "text" }],
        });
        const label2 = API.createElement({
          type: "text",
          id: "dup82-t2",
          x: 80,
          y: 370,
          width: 40,
          height: 20,
          text: "lbl2",
          containerId: arrow2.id,
          frameId: null,
        });
        const deletedChild2 = API.createElement({
          type: "rectangle",
          id: "dup82-del-child2",
          x: 20,
          y: 320,
          width: 40,
          height: 40,
          frameId: frame2.id,
          isDeleted: true,
        });
        const deletedGroupSibling = API.createElement({
          type: "rectangle",
          id: "dup82-del-gsib",
          x: 340,
          y: 320,
          width: 40,
          height: 40,
          groupIds: ["dup82-g"],
          isDeleted: true,
        });
        const partner = API.createElement({
          type: "rectangle",
          id: "dup82-partner",
          x: 340,
          y: 380,
          width: 60,
          height: 60,
          groupIds: ["dup82-g"],
        });
        const unrelatedGroupEl = API.createElement({
          type: "rectangle",
          id: "dup82-unrelated-g",
          x: 500,
          y: 380,
          width: 60,
          height: 60,
          groupIds: ["dup82-false-g"],
        });

        API.setElements([
          arrow2,
          deletedChild2,
          frame2,
          deletedGroupSibling,
          partner,
          label2,
          unrelatedGroupEl,
        ]);
        API.setAppState({
          selectedElementIds: { [frame2.id]: true, [partner.id]: true },
          selectedGroupIds: { "dup82-g": true, "dup82-false-g": false },
        });

        act(() => {
          h.app.actionManager.executeAction(actionDuplicateSelection);
        });

        const frame2Dup = getCloneByOrigId(frame2.id)!;
        const arrow2Dup = getCloneByOrigId(arrow2.id)!;
        const label2Dup = getCloneByOrigId(label2.id)!;
        const partnerDup = getCloneByOrigId(partner.id)!;
        expect(frame2Dup).toBeDefined();
        expect(arrow2Dup).toBeDefined();
        expect(label2Dup).toBeDefined();
        expect(partnerDup).toBeDefined();
        expect(getCloneByOrigId(deletedChild2.id, true)).toBeNull();
        expect(getCloneByOrigId(deletedGroupSibling.id, true)).toBeNull();
        expect(getCloneByOrigId(unrelatedGroupEl.id, true)).toBeNull();
        expect(arrow2Dup.frameId).toBe(frame2Dup.id);
        expect(label2Dup.frameId).toBeNull();
        expect("containerId" in label2Dup ? label2Dup.containerId : null).toBe(
          arrow2Dup.id,
        );
        expect(arrow2Dup.boundElements).toEqual([
          { id: label2Dup.id, type: "text" },
        ]);

        const idsAfter2 = h.elements.map((el) => el.id);
        const a2DupIdx = idsAfter2.indexOf(arrow2Dup.id);
        const t2DupIdx = idsAfter2.indexOf(label2Dup.id);
        const f2DupIdx = idsAfter2.indexOf(frame2Dup.id);
        expect(t2DupIdx).toBe(a2DupIdx + 1);
        expect(f2DupIdx).toBe(t2DupIdx + 1);

        // Case 3 (Blocker #1): Duplicating a group whose trailing arrow label has groupIds: []
        // and an ungrouped frame whose trailing child arrow label has frameId: null must NOT
        // wedge the duplicates between the original [arrow, label] pair
        const gRect = API.createElement({
          type: "rectangle",
          id: "dup82-b1-rect",
          x: 0,
          y: 600,
          width: 60,
          height: 60,
          groupIds: ["dup82-b1-g"],
        });
        const gArrow = API.createElement({
          type: "arrow",
          id: "dup82-b1-arrow",
          x: 100,
          y: 630,
          width: 100,
          height: 0,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
          groupIds: ["dup82-b1-g"],
          boundElements: [{ id: "dup82-b1-lbl", type: "text" }],
        });
        const gLabel = API.createElement({
          type: "text",
          id: "dup82-b1-lbl",
          x: 130,
          y: 620,
          width: 40,
          height: 20,
          text: "glbl",
          containerId: gArrow.id,
          groupIds: [],
        });
        API.setElements([gRect, gArrow, gLabel]);
        API.setAppState({
          selectedElementIds: { [gRect.id]: true, [gArrow.id]: true },
          selectedGroupIds: { "dup82-b1-g": true },
        });
        act(() => {
          h.app.actionManager.executeAction(actionDuplicateSelection);
        });
        const idsAfter3a = h.elements.map((el) => el.id);
        expect(idsAfter3a.indexOf(gLabel.id)).toBe(
          idsAfter3a.indexOf(gArrow.id) + 1,
        );
        expect(
          idsAfter3a.indexOf(getCloneByOrigId(gRect.id)!.id),
        ).toBeGreaterThan(idsAfter3a.indexOf(gLabel.id));

        const fTrail = API.createElement({
          type: "frame",
          id: "dup82-b1-frame",
          x: 300,
          y: 600,
          width: 240,
          height: 160,
        });
        const fArrow = API.createElement({
          type: "arrow",
          id: "dup82-b1-farrow",
          x: 330,
          y: 660,
          width: 100,
          height: 0,
          points: [pointFrom<LocalPoint>(0, 0), pointFrom<LocalPoint>(100, 0)],
          frameId: fTrail.id,
          boundElements: [{ id: "dup82-b1-flbl", type: "text" }],
        });
        const fLabel = API.createElement({
          type: "text",
          id: "dup82-b1-flbl",
          x: 360,
          y: 650,
          width: 40,
          height: 20,
          text: "flbl",
          containerId: fArrow.id,
          frameId: null,
        });
        API.setElements([fTrail, fArrow, fLabel]);
        API.setSelectedElements([fTrail]);
        act(() => {
          h.app.actionManager.executeAction(actionDuplicateSelection);
        });
        const idsAfter3b = h.elements.map((el) => el.id);
        expect(idsAfter3b.indexOf(fLabel.id)).toBe(
          idsAfter3b.indexOf(fArrow.id) + 1,
        );
        expect(
          idsAfter3b.indexOf(getCloneByOrigId(fArrow.id)!.id),
        ).toBeGreaterThan(idsAfter3b.indexOf(fLabel.id));

        expect(consoleErrorSpy).not.toHaveBeenCalled();
      } finally {
        consoleErrorSpy.mockRestore();
      }
    });
  });
});
