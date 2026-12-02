import { describe, expect, it, vi } from "vitest";

import * as utilsModule from "@excalidraw/utils";

import type { RenderEnvironment } from "@excalidraw/element";
import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

import {
  convertMermaidToExcalidraw,
  insertToEditor,
  resetPreview,
} from "./common";

import type { AppClassProperties } from "../../types";

type ConvertMermaidArgs = Parameters<typeof convertMermaidToExcalidraw>[0];
type ParseMermaidToExcalidraw = Awaited<
  ConvertMermaidArgs["mermaidToExcalidrawLib"]["api"]
>["parseMermaidToExcalidraw"];

const createConvertArgs = (
  mermaidDefinition: string,
  parseMermaidToExcalidraw: ParseMermaidToExcalidraw,
): ConvertMermaidArgs => {
  const parent = document.createElement("div");
  const canvas = document.createElement("div");
  parent.appendChild(canvas);

  return {
    canvasRef: { current: canvas },
    mermaidToExcalidrawLib: {
      status: "loaded" as const,
      api: Promise.resolve({ parseMermaidToExcalidraw }),
    },
    mermaidDefinition,
    setError: vi.fn(),
    data: {
      current: {
        elements: [],
        files: null,
      },
    },
    theme: "light",
  };
};

describe("convertMermaidToExcalidraw", () => {
  it("returns the original parse error when quote-normalized fallback also fails", async () => {
    const originalError = new Error("Parse error on line 9: ...");
    const fallbackError = new Error("Parse error on line 6: ...");

    const parseMermaidToExcalidraw = vi
      .fn<ParseMermaidToExcalidraw>()
      .mockRejectedValueOnce(originalError)
      .mockRejectedValueOnce(fallbackError);

    const mermaidDefinition =
      'graph TD\nA["One"]\nB["Two"]x\nC["Three"]\nD["Four"]';

    const result = await convertMermaidToExcalidraw(
      createConvertArgs(mermaidDefinition, parseMermaidToExcalidraw),
    );

    expect(parseMermaidToExcalidraw).toHaveBeenCalledTimes(2);
    expect(parseMermaidToExcalidraw).toHaveBeenNthCalledWith(
      1,
      mermaidDefinition,
    );
    expect(parseMermaidToExcalidraw).toHaveBeenNthCalledWith(
      2,
      mermaidDefinition.replace(/"/g, "'"),
    );

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe(originalError);
    }
  });

  it("does not retry quote normalization when the input has no double quotes", async () => {
    const originalError = new Error("Parse error on line 9: ...");
    const parseMermaidToExcalidraw = vi
      .fn<ParseMermaidToExcalidraw>()
      .mockRejectedValueOnce(originalError);

    const mermaidDefinition = "graph TD\nA[One]\nB[Two]x";

    const result = await convertMermaidToExcalidraw(
      createConvertArgs(mermaidDefinition, parseMermaidToExcalidraw),
    );

    expect(parseMermaidToExcalidraw).toHaveBeenCalledTimes(1);
    expect(parseMermaidToExcalidraw).toHaveBeenCalledWith(mermaidDefinition);

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe(originalError);
    }
  });

  it("resetPreview clears data.current and error even when canvasRef is null (#116)", () => {
    const setError = vi.fn();
    const data = {
      current: {
        elements: [{ id: "el-1" } as unknown as NonDeletedExcalidrawElement],
        files: {},
      },
    };

    resetPreview({
      canvasRef: { current: null },
      setError,
      data,
    });

    expect(data.current).toEqual({ elements: [], files: null });
    expect(setError).toHaveBeenCalledWith(null);
  });

  it("convertMermaidToExcalidraw honors shouldCommit after parse & exportScene and forwards renderEnvironment (#116)", async () => {
    let commitAllowed = true;
    const staleEl = { id: "keep-me" } as unknown as NonDeletedExcalidrawElement;
    const args = createConvertArgs(
      "flowchart TD\nA --> B",
      vi.fn<ParseMermaidToExcalidraw>().mockImplementation(async () => {
        commitAllowed = false;
        return {
          elements: [
            {
              id: "stale-parsed",
              type: "rectangle",
              x: 0,
              y: 0,
              width: 100,
              height: 50,
            },
          ],
        };
      }),
    );
    args.data.current = { elements: [staleEl], files: null };

    const result = await convertMermaidToExcalidraw({
      ...args,
      shouldCommit: () => commitAllowed,
    });

    expect(result).toEqual({ success: false });
    expect(args.data.current.elements).toEqual([staleEl]);
    expect(args.setError).not.toHaveBeenCalled();
    expect(args.canvasRef.current?.childNodes.length).toBe(0);

    // Also test cancellation during exportScene & forwarding renderEnvironment
    let commitExport = true;
    const fakeCanvas = document.createElement("canvas");
    const exportSpy = vi
      .spyOn(utilsModule, "exportScene")
      .mockImplementation(async () => {
        commitExport = false;
        return fakeCanvas;
      });
    const fakeRenderEnv = {
      createCanvas: vi.fn(),
      createImage: vi.fn(),
    } as unknown as RenderEnvironment;

    try {
      const args2 = createConvertArgs(
        "flowchart TD\nA --> B",
        vi.fn<ParseMermaidToExcalidraw>().mockResolvedValue({
          elements: [
            {
              id: "exported-stale",
              type: "rectangle",
              x: 0,
              y: 0,
              width: 100,
              height: 50,
            },
          ],
        }),
      );
      args2.data.current = { elements: [staleEl], files: null };

      const result2 = await convertMermaidToExcalidraw({
        ...args2,
        renderEnvironment: fakeRenderEnv,
        shouldCommit: () => commitExport,
      });

      expect(result2).toEqual({ success: false });
      expect(args2.data.current.elements).toEqual([staleEl]);
      expect(args2.setError).not.toHaveBeenCalled();
      expect(exportSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          config: expect.objectContaining({
            environment: fakeRenderEnv,
          }),
        }),
      );
    } finally {
      exportSpy.mockRestore();
    }
  });

  it("insertToEditor is a no-op when app.state.viewModeEnabled is true (#116)", () => {
    const addElementsFromPasteOrLibrary = vi.fn();
    const setOpenDialog = vi.fn();
    const app = {
      state: { viewModeEnabled: true },
      addElementsFromPasteOrLibrary,
      setOpenDialog,
    } as unknown as AppClassProperties;

    insertToEditor({
      app,
      data: {
        current: {
          elements: [{ id: "el-1" } as unknown as NonDeletedExcalidrawElement],
          files: null,
        },
      },
      text: "flowchart TD\nA-->B",
      shouldSaveMermaidDataToStorage: true,
    });

    expect(addElementsFromPasteOrLibrary).not.toHaveBeenCalled();
    expect(setOpenDialog).not.toHaveBeenCalled();
  });
});
