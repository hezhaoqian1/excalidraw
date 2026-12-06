import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { reseed, STATS_PANELS } from "@excalidraw/common";
import * as elementModule from "@excalidraw/element";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

import * as statsUtils from "../../components/Stats/utils";
import { Excalidraw } from "../../index";
import { API } from "../helpers/api";
import { Pointer, UI } from "../helpers/ui";
import { act, render, unmountComponent } from "../test-utils";

unmountComponent();

const { h } = window;
const mouse = new Pointer("mouse");

const buildSceneWithFrame = () => {
  const frame = API.createElement({
    type: "frame",
    id: "stats-frame",
    x: 100,
    y: 100,
    width: 200,
    height: 150,
  });
  const children: NonDeletedExcalidrawElement[] = [];
  for (let i = 0; i < 15; i++) {
    children.push(
      API.createElement({
        type: "rectangle",
        id: `stats-child-${i}`,
        x: 110 + (i % 5) * 35,
        y: 110 + Math.floor(i / 5) * 40,
        width: 25,
        height: 25,
        frameId: frame.id,
      }),
    );
  }
  const outerAnchor = API.createElement({
    type: "rectangle",
    id: "stats-outer-anchor",
    x: 0,
    y: 0,
    width: 1000,
    height: 800,
  });
  const extras: NonDeletedExcalidrawElement[] = [];
  for (let i = 0; i < 180; i++) {
    extras.push(
      API.createElement({
        type: "rectangle",
        id: `stats-extra-${i}`,
        x: 10 + (i % 20) * 40,
        y: 300 + Math.floor(i / 20) * 40,
        width: 20,
        height: 20,
      }),
    );
  }
  const all = [outerAnchor, ...children, frame, ...extras];
  API.setElements(all);
  return { frame, totalCount: all.length };
};

const countFullSceneBoundsCalls = (
  spy: { mock: { calls: readonly (readonly unknown[])[] } },
  minLength: number,
) =>
  spy.mock.calls.filter(
    (call) => Array.isArray(call[0]) && call[0].length >= minLength,
  ).length;

const readSceneStatsWidthHeight = (container: HTMLElement) => {
  const rows = Array.from(container.querySelectorAll(".exc-stats__row"));
  let width: string | null = null;
  let height: string | null = null;
  for (const row of rows) {
    const cells = row.querySelectorAll(":scope > div");
    if (cells.length === 2) {
      const label = cells[0].textContent?.trim();
      const val = cells[1].textContent?.trim() ?? null;
      if (label === "Width" && width === null) {
        width = val;
      } else if (label === "Height" && height === null) {
        height = val;
      }
    }
  }
  return { width, height };
};

describe("Stats panel interactive drag performance (#137b)", () => {
  beforeEach(() => {
    localStorage.clear();
    reseed(11);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("defers full-scene getCommonBounds during active Frame drag, keeps X/Y live, and flushes once synchronously on pointerup", async () => {
    const { container } = await render(<Excalidraw />);
    const { frame, totalCount } = buildSceneWithFrame();

    API.setAppState({
      stats: {
        open: true,
        panels: STATS_PANELS.generalStats | STATS_PANELS.elementProperties,
      },
    });
    API.setSelectedElements([h.scene.getNonDeletedElement(frame.id)!]);

    expect(readSceneStatsWidthHeight(container)).toEqual({
      width: "1000",
      height: "800",
    });

    const boundsSpy = vi.spyOn(elementModule, "getCommonBounds");
    const lockSpy = vi.spyOn(statsUtils, "isStatsElementLocked");
    boundsSpy.mockClear();
    lockSpy.mockClear();

    // PointerDown on left border of frame (x=100, y=175)
    mouse.downAt(100, 175);
    // Drag across multiple steps moving frame beyond outerAnchor right edge (x > 1000)
    mouse.moveTo(150, 195);
    expect(h.state.selectedElementsAreBeingDragged).toBe(true);

    boundsSpy.mockClear();
    lockSpy.mockClear();

    mouse.moveTo(400, 225);
    await new Promise((resolve) => setTimeout(resolve, 65));
    mouse.moveTo(700, 255);
    mouse.moveTo(1050, 275);

    // Zero full-scene getCommonBounds calls while dragging
    expect(countFullSceneBoundsCalls(boundsSpy, totalCount)).toBe(0);

    // Single-element lock check runs once per render (<= 3 renders for 3 moves), NOT 5x per render!
    expect(lockSpy.mock.calls.length).toBeLessThanOrEqual(4);

    // Live X/Y Stats inputs stay synchronously updated during drag (Drag Shot 1 contract)
    const liveFrame = h.scene.getNonDeletedElement(frame.id)!;
    const xInput = UI.queryStatsProperty("X")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement | null;
    const yInput = UI.queryStatsProperty("Y")?.querySelector(
      ".drag-input",
    ) as HTMLInputElement | null;
    expect(xInput?.value).toBe(String(Math.round(liveFrame.x)));
    expect(yInput?.value).toBe(String(Math.round(liveFrame.y)));

    // Release pointer -> flushes full-scene getCommonBounds synchronously ONCE with updated bbox
    mouse.upAt(1050, 275);
    expect(h.state.selectedElementsAreBeingDragged).toBe(false);
    expect(countFullSceneBoundsCalls(boundsSpy, totalCount)).toBe(1);
    const expectedWidth = String(Math.round(liveFrame.x + liveFrame.width));
    expect(readSceneStatsWidthHeight(container).width).toBe(expectedWidth);
  });

  it("skips full-scene getCommonBounds while generalStats is collapsed and computes once when expanded without redundant re-compute", async () => {
    const { container } = await render(<Excalidraw />);
    const { frame, totalCount } = buildSceneWithFrame();

    const boundsSpy = vi.spyOn(elementModule, "getCommonBounds");

    API.setAppState({
      stats: {
        open: true,
        panels: STATS_PANELS.elementProperties, // generalStats collapsed
      },
    });
    API.setSelectedElements([h.scene.getNonDeletedElement(frame.id)!]);
    expect(countFullSceneBoundsCalls(boundsSpy, totalCount)).toBe(0);

    // Mutate frame outside original bbox while collapsed -> still 0 calls
    act(() => {
      h.scene.mutateElement(h.scene.getNonDeletedElement(frame.id)!, {
        x: 1100,
      });
    });
    expect(countFullSceneBoundsCalls(boundsSpy, totalCount)).toBe(0);

    // Expand generalStats -> computes synchronously ONCE (1100 + 200 = 1300)
    API.setAppState({
      stats: {
        open: true,
        panels: STATS_PANELS.generalStats | STATS_PANELS.elementProperties,
      },
    });
    expect(countFullSceneBoundsCalls(boundsSpy, totalCount)).toBe(1);
    expect(readSceneStatsWidthHeight(container)).toEqual({
      width: "1300",
      height: "800",
    });

    // Collapse & immediately re-expand with no scene change -> 0 redundant calls
    boundsSpy.mockClear();
    API.setAppState({
      stats: {
        open: true,
        panels: STATS_PANELS.elementProperties,
      },
    });
    API.setAppState({
      stats: {
        open: true,
        panels: STATS_PANELS.generalStats | STATS_PANELS.elementProperties,
      },
    });
    expect(countFullSceneBoundsCalls(boundsSpy, totalCount)).toBe(0);
  });

  it("short-circuits isPropertyEditable(frame, 'angle') in O(1) without scanning elementsMap.values()", () => {
    const frame = API.createElement({
      type: "frame",
      id: "angle-frame",
      x: 0,
      y: 0,
      width: 200,
      height: 150,
    });
    const map = new Map([[frame.id, frame]]);
    const valuesSpy = vi.spyOn(map, "values");

    expect(statsUtils.isPropertyEditable(frame, "angle", map)).toBe(false);
    expect(valuesSpy).toHaveBeenCalledTimes(0);
  });

  it("single-frame Stats render uses O(children) childrenByFrameId instead of scanning elementsMap.values()", async () => {
    await render(<Excalidraw />);
    const { frame } = buildSceneWithFrame();

    const liveMap = h.scene.getNonDeletedElementsMap();
    const valuesSpy = vi.spyOn(liveMap, "values");

    API.setAppState({
      stats: {
        open: true,
        panels: STATS_PANELS.elementProperties,
      },
    });
    API.setSelectedElements([h.scene.getNonDeletedElement(frame.id)!]);

    expect(valuesSpy).toHaveBeenCalledTimes(0);
  });
});
