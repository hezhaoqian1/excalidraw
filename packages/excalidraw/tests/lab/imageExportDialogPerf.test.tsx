import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as commonModule from "@excalidraw/common";

import { prepareElementsForExport } from "../../data";
import * as blobModule from "../../data/blob";
import { Excalidraw } from "../../index";
import * as exportModule from "../../scene/export";
import { API } from "../helpers/api";
import {
  act,
  fireEvent,
  render,
  unmountComponent,
  waitFor,
} from "../test-utils";

unmountComponent();

const { h } = window;

const makeMockCanvas = (width = 200, height = 150) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

describe("ImageExportDialog single-clone & preview render dedupe (#140)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(300);
    vi.spyOn(blobModule, "canvasToBlob").mockResolvedValue(
      new Blob(["png"], { type: "image/png" }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("clones elements only once on open and skips re-clone / preview rebuild on projectName, exportScale, or embedScene changes", async () => {
    await render(<Excalidraw />);
    const r1 = API.createElement({
      type: "rectangle",
      id: "exp-r1",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "exp-r2",
      x: 150,
      y: 0,
      width: 100,
      height: 80,
    });
    API.setElements([r1, r2]);
    API.setSelectedElements([h.scene.getNonDeletedElement(r1.id)!]);

    const cloneSpy = vi.spyOn(commonModule, "cloneJSON");
    const createdCanvases: HTMLCanvasElement[] = [];
    const exportSceneSpy = vi
      .spyOn(exportModule, "exportScene")
      .mockImplementation(async () => {
        const c = makeMockCanvas(320, 240);
        createdCanvases.push(c);
        return c as unknown as Awaited<
          ReturnType<typeof exportModule.exportScene>
        >;
      });

    API.setAppState({ openDialog: { name: "imageExport" } });

    await waitFor(() => {
      expect(exportSceneSpy).toHaveBeenCalledTimes(1);
    });

    const elementArrayClonesOnOpen = cloneSpy.mock.calls.filter((call) =>
      Array.isArray(call[0]),
    ).length;
    expect(elementArrayClonesOnOpen).toBe(1);

    cloneSpy.mockClear();

    // 1. Typing projectName must NOT re-clone elements or rebuild preview
    const nameInput = document.querySelector<HTMLInputElement>(
      ".ImageExportModal__preview__filename input.TextInput",
    );
    expect(nameInput).not.toBeNull();
    fireEvent.change(nameInput!, { target: { value: "diagram-1" } });
    fireEvent.change(nameInput!, { target: { value: "diagram-12" } });

    // 2. Switching exportScale (1x -> 2x -> 3x) must NOT re-clone or rebuild preview
    const scaleChoices = Array.from(
      document.querySelectorAll<HTMLElement>(".RadioGroup__choice"),
    );
    const choice2x = scaleChoices.find((el) => el.textContent?.includes("2"));
    const choice3x = scaleChoices.find((el) => el.textContent?.includes("3"));
    expect(choice2x).toBeDefined();
    expect(choice3x).toBeDefined();
    fireEvent.click(choice2x!.querySelector("input") ?? choice2x!);
    fireEvent.click(choice3x!.querySelector("input") ?? choice3x!);

    // 3. Toggling embedScene must NOT re-clone or rebuild preview
    const embedSwitch = document.querySelector<HTMLInputElement>(
      'input[name="exportEmbedSwitch"]',
    );
    expect(embedSwitch).not.toBeNull();
    fireEvent.click(embedSwitch!);

    await act(async () => {
      await Promise.resolve();
    });

    expect(
      cloneSpy.mock.calls.filter((call) => Array.isArray(call[0])).length,
    ).toBe(0);
    expect(exportSceneSpy).toHaveBeenCalledTimes(1);

    // 4. Toggling visual setting (exportBackground) MUST rebuild preview and zero previous canvas
    const firstCanvas = createdCanvases[0];
    expect(firstCanvas.width).toBe(320);
    const bgSwitch = document.querySelector<HTMLInputElement>(
      'input[name="exportBackgroundSwitch"]',
    )!;
    fireEvent.click(bgSwitch);

    await waitFor(() => {
      expect(exportSceneSpy).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => {
      expect(firstCanvas.width).toBe(0);
      expect(firstCanvas.height).toBe(0);
    });

    // 5. Toggling dark mode MUST rebuild preview and zero second canvas
    const secondCanvas = createdCanvases[1];
    const darkSwitch = document.querySelector<HTMLInputElement>(
      'input[name="exportDarkModeSwitch"]',
    )!;
    fireEvent.click(darkSwitch);
    await waitFor(() => {
      expect(exportSceneSpy).toHaveBeenCalledTimes(3);
    });
    await waitFor(() => {
      expect(secondCanvas.width).toBe(0);
      expect(secondCanvas.height).toBe(0);
    });

    // 6. Toggling exportOnlySelected rebuilds preview with 0 extra cloneJSON calls
    const selSwitch = document.querySelector<HTMLInputElement>(
      'input[name="exportOnlySelected"]',
    )!;
    fireEvent.click(selSwitch);
    await waitFor(() => {
      expect(exportSceneSpy).toHaveBeenCalledTimes(4);
    });
    expect(
      cloneSpy.mock.calls.filter((call) => Array.isArray(call[0])).length,
    ).toBe(0);

    // 7. Closing dialog (unmount) zeros the currently mounted preview canvas backing store
    const finalCanvas = createdCanvases[3];
    await waitFor(() => {
      expect(
        document.querySelector(".ImageExportModal__preview__canvas canvas"),
      ).toBe(finalCanvas);
    });
    API.setAppState({ openDialog: null });
    expect(finalCanvas.width).toBe(0);
    expect(finalCanvas.height).toBe(0);
  });

  it("zeros discarded canvas when a superseded async preview resolves stale", async () => {
    await render(<Excalidraw />);
    const r1 = API.createElement({
      type: "rectangle",
      id: "stale-r1",
      x: 0,
      y: 0,
      width: 80,
      height: 80,
    });
    API.setElements([r1]);

    const resolvers: Array<(c: HTMLCanvasElement) => void> = [];
    vi.spyOn(exportModule, "exportScene").mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push((c) =>
            resolve(
              c as unknown as Awaited<
                ReturnType<typeof exportModule.exportScene>
              >,
            ),
          );
        }),
    );

    API.setAppState({ openDialog: { name: "imageExport" } });
    await waitFor(() => expect(resolvers).toHaveLength(1));

    const bgSwitch = document.querySelector<HTMLInputElement>(
      'input[name="exportBackgroundSwitch"]',
    )!;
    fireEvent.click(bgSwitch);
    await waitFor(() => expect(resolvers).toHaveLength(2));

    const staleCanvas = makeMockCanvas(256, 256);
    const freshCanvas = makeMockCanvas(128, 128);

    await act(async () => {
      resolvers[1](freshCanvas);
      resolvers[0](staleCanvas);
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(staleCanvas.width).toBe(0);
      expect(staleCanvas.height).toBe(0);
    });
    expect(freshCanvas.width).toBe(128);
    expect(freshCanvas.height).toBe(128);
  });

  it("prepareElementsForExport preserves default cloning and skips cloning only when skipClone is true", () => {
    const rect = API.createElement({
      type: "rectangle",
      id: "prep-r1",
      x: 10,
      y: 20,
      width: 50,
      height: 60,
    });
    const cloneSpy = vi.spyOn(commonModule, "cloneJSON");

    const cloned = prepareElementsForExport(
      [rect],
      { selectedElementIds: {} },
      false,
    );
    expect(cloned.exportedElements[0]).not.toBe(rect);
    expect(cloneSpy).toHaveBeenCalledTimes(1);

    cloneSpy.mockClear();
    const uncloned = prepareElementsForExport(
      [rect],
      { selectedElementIds: {} },
      false,
      { skipClone: true },
    );
    expect(uncloned.exportedElements[0]).toBe(rect);
    expect(cloneSpy).toHaveBeenCalledTimes(0);
  });

  it("recovers cleanly from preview error without React removeChild crash and removes zeroed canvas on error (#146a)", async () => {
    await render(<Excalidraw />);
    const r1 = API.createElement({
      type: "rectangle",
      id: "err-rec-r1",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
    });
    const r2 = API.createElement({
      type: "rectangle",
      id: "err-rec-r2",
      x: 200,
      y: 0,
      width: 100,
      height: 80,
    });
    API.setElements([r1, r2]);
    API.setSelectedElements([h.scene.getNonDeletedElement(r1.id)!]);

    const createdCanvases: HTMLCanvasElement[] = [];
    vi.spyOn(exportModule, "exportScene").mockImplementation(async () => {
      const c = makeMockCanvas(200, 150);
      createdCanvases.push(c);
      return c as unknown as Awaited<
        ReturnType<typeof exportModule.exportScene>
      >;
    });
    const toBlobSpy = vi.mocked(blobModule.canvasToBlob);
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    // 1. Initial open (selection only) -> succeeds and mounts first canvas
    API.setAppState({ openDialog: { name: "imageExport" } });
    await waitFor(() => {
      expect(
        document.querySelector(".ImageExportModal__preview__canvas canvas"),
      ).toBe(createdCanvases[0]);
    });

    // 2. Toggle Only selected OFF while canvasToBlob throws CANVAS_POSSIBLY_TOO_BIG
    const tooBigError = Object.assign(new Error("canvas too big"), {
      name: "CANVAS_POSSIBLY_TOO_BIG",
    });
    toBlobSpy.mockRejectedValueOnce(tooBigError);

    const selSwitch = document.querySelector<HTMLInputElement>(
      'input[name="exportOnlySelected"]',
    )!;
    fireEvent.click(selSwitch);

    await waitFor(() => {
      expect(
        document.querySelector(".ImageExportModal__preview__canvas h3"),
      ).not.toBeNull();
    });
    // Zeroed previous canvas must be removed from DOM (no zombie 0x0 <canvas>)
    expect(createdCanvases[0].width).toBe(0);
    expect(createdCanvases[0].height).toBe(0);
    expect(
      document.querySelector(".ImageExportModal__preview__canvas canvas"),
    ).toBeNull();

    // 3. Recover by toggling Only selected back ON -> must NOT throw React NotFoundError
    toBlobSpy.mockResolvedValueOnce(new Blob(["png"], { type: "image/png" }));
    fireEvent.click(selSwitch);

    await waitFor(() => {
      expect(
        document.querySelector(".ImageExportModal__preview__canvas h3"),
      ).toBeNull();
      expect(
        document.querySelector(".ImageExportModal__preview__canvas canvas"),
      ).toBe(createdCanvases[2]);
    });

    expect(createdCanvases[2].width).toBe(200);
    expect(createdCanvases[2].height).toBe(150);
    const domCrashLogged = consoleErrorSpy.mock.calls.some((args) =>
      args.some((a) => String(a).includes("removeChild")),
    );
    expect(domCrashLogged).toBe(false);
  });
});
