import tEXt from "png-chunk-text";
import encodePng from "png-chunks-encode";
import decodePng from "png-chunks-extract";
import React from "react";

import { MIME_TYPES, SVG_NS } from "@excalidraw/common";

import type {
  ExcalidrawElement,
  FileId,
  FractionalIndex,
  NonDeletedExcalidrawElement,
} from "@excalidraw/element/types";

import { getDefaultAppState } from "../appState";
import * as clipboardModule from "../clipboard";
import { exportCanvas, prepareElementsForExport } from "../data";
import { blobToArrayBuffer, getDataURL, loadFromBlob } from "../data/blob";
import { stringToBase64 } from "../data/encode";
import * as filesystemModule from "../data/filesystem";
import { decodePngMetadata, encodePngMetadata } from "../data/image";
import { serializeAsJSON } from "../data/json";
import { resaveAsImageWithScene } from "../data/resave";
import { ImageSceneDataError } from "../errors";
import { t } from "../i18n";
import { Excalidraw } from "../index";
import * as staticSvgSceneModule from "../renderer/staticSvgScene";
import {
  decodeSvgBase64Payload,
  encodeSvgBase64Payload,
  exportScene,
} from "../scene/export";

import { API } from "./helpers/api";
import { mockHTMLImageElement } from "./helpers/mocks";
import { render, waitFor } from "./test-utils";

import type { ExportedElements } from "../data";
import type { BinaryFiles } from "../types";

const { h } = window;

const testElements = [
  {
    ...API.createElement({
      type: "text",
      id: "A",
      text: "😀",
      // a valid index, as in a real scene (restoring on export would
      // otherwise re-index it, bumping its version with a random nonce)
      index: "a0" as FractionalIndex,
    }),
    // can't get jsdom text measurement to work so this is a temp hack
    // to ensure the element isn't stripped as invisible
    width: 16,
    height: 16,
  },
];

// tiny polyfill for TextDecoder.decode on which we depend
Object.defineProperty(window, "TextDecoder", {
  value: class TextDecoder {
    decode(ab: ArrayBuffer) {
      return new Uint8Array(ab).reduce(
        (acc, c) => acc + String.fromCharCode(c),
        "",
      );
    }
  },
});

describe("export", () => {
  beforeEach(async () => {
    await render(<Excalidraw />);
  });

  it("export embedded png and reimport", async () => {
    const pngBlob = await API.loadFile("./fixtures/smiley.png");
    const pngBlobEmbedded = await encodePngMetadata({
      blob: pngBlob,
      metadata: serializeAsJSON(testElements, h.state, {}, "local"),
    });
    await API.drop([{ kind: "file", file: pngBlobEmbedded }]);

    await waitFor(() => {
      expect(h.elements).toEqual([
        expect.objectContaining({ type: "text", text: "😀" }),
      ]);
    });
  });

  it("test encoding/decoding scene for SVG export", async () => {
    const metadataElement = document.createElementNS(SVG_NS, "metadata");

    encodeSvgBase64Payload({
      metadataElement,
      payload: serializeAsJSON(testElements, h.state, {}, "local"),
    });

    const decoded = JSON.parse(
      decodeSvgBase64Payload({ svg: metadataElement.innerHTML }),
    );
    expect(decoded.elements).toEqual([
      expect.objectContaining({ type: "text", text: "😀" }),
    ]);
  });

  it("exports SVG at the export scale", async () => {
    const copySpy = vi
      .spyOn(clipboardModule, "copyTextToSystemClipboard")
      .mockResolvedValue();
    const exportedWidthAt = async (exportScale: number) => {
      const appState = { ...h.state, exportScale };
      const { exportedElements } = prepareElementsForExport(
        testElements,
        appState,
        false,
      );
      await exportCanvas(
        "clipboard-svg",
        exportedElements,
        appState,
        {},
        { exportingFrame: null },
      );
      const svg = copySpy.mock.lastCall![0] as string;
      return Number(/<svg[^>]* width="([\d.]+)"/.exec(svg)![1]);
    };

    expect(await exportedWidthAt(2)).toBe((await exportedWidthAt(1)) * 2);
    copySpy.mockRestore();
  });

  it("export svg-embedded scene", async () => {
    const svg = await exportScene({
      type: "svg",
      data: {
        elements: testElements,
        appState: getDefaultAppState(),
        files: {},
      },
      config: { embedScene: true },
    });
    const svgText = svg.outerHTML;

    expect(svgText).toMatchSnapshot(`svg-embdedded scene export output`);
  });

  it("import embedded png (legacy v1)", async () => {
    await API.drop([
      {
        kind: "file",
        file: await API.loadFile("./fixtures/test_embedded_v1.png"),
      },
    ]);
    await waitFor(() => {
      expect(h.elements).toEqual([
        expect.objectContaining({ type: "text", text: "test" }),
      ]);
    });
  });

  it("import embedded png (v2)", async () => {
    await API.drop([
      {
        kind: "file",
        file: await API.loadFile("./fixtures/smiley_embedded_v2.png"),
      },
    ]);
    await waitFor(() => {
      expect(h.elements).toEqual([
        expect.objectContaining({ type: "text", text: "😀" }),
      ]);
    });
  });

  it("import embedded svg (legacy v1)", async () => {
    await API.drop([
      {
        kind: "file",
        file: await API.loadFile("./fixtures/test_embedded_v1.svg"),
      },
    ]);
    await waitFor(() => {
      expect(h.elements).toEqual([
        expect.objectContaining({ type: "text", text: "test" }),
      ]);
    });
  });

  it("import embedded svg (v2)", async () => {
    await API.drop([
      {
        kind: "file",
        file: await API.loadFile("./fixtures/smiley_embedded_v2.svg"),
      },
    ]);
    await waitFor(() => {
      expect(h.elements).toEqual([
        expect.objectContaining({ type: "text", text: "😀" }),
      ]);
    });
  });

  it("exporting svg containing transformed images", async () => {
    const normalizeAngle = (angle: number) => (angle / 180) * Math.PI;

    const elements = [
      API.createElement({
        type: "image",
        fileId: "file_A",
        x: 0,
        y: 0,
        scale: [1, 1],
        width: 100,
        height: 100,
        angle: normalizeAngle(315),
      }),
      API.createElement({
        type: "image",
        fileId: "file_A",
        x: 100,
        y: 0,
        scale: [-1, 1],
        width: 50,
        height: 50,
        angle: normalizeAngle(45),
      }),
      API.createElement({
        type: "image",
        fileId: "file_A",
        x: 0,
        y: 100,
        scale: [1, -1],
        width: 100,
        height: 100,
        angle: normalizeAngle(45),
      }),
      API.createElement({
        type: "image",
        fileId: "file_A",
        x: 100,
        y: 100,
        scale: [-1, -1],
        width: 50,
        height: 50,
        angle: normalizeAngle(315),
      }),
    ];
    const appState = getDefaultAppState();
    const files = {
      file_A: {
        id: "file_A" as FileId,
        dataURL: await getDataURL(await API.loadFile("./fixtures/deer.png")),
        mimeType: "image/png",
        created: Date.now(),
        lastRetrieved: Date.now(),
      },
    } as const;

    const svg = await exportScene({
      type: "svg",
      data: {
        elements,
        appState,
        files,
      },
      config: { canvasBackgroundColor: false },
    });

    const svgText = svg.outerHTML;

    // expect 1 <image> element (deduped)
    expect(svgText.match(/<image/g)?.length).toBe(1);
    // expect 4 <use> elements (one for each excalidraw image element)
    expect(svgText.match(/<use/g)?.length).toBe(4);

    // in case of regressions, save the SVG to a file and visually compare to:
    // src/tests/fixtures/svg-image-exporting-reference.svg
    expect(svgText).toMatchSnapshot(`svg export output`);
  });

  describe("UI PNG exportCanvas & resaveAsImageWithScene embedScene parity (#96)", () => {
    const readBlobText = (blob: Blob): Promise<string> =>
      new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          if (typeof reader.result === "string") {
            resolve(reader.result);
          } else {
            reject(new Error("Expected text blob"));
          }
        };
        reader.onerror = () => reject(reader.error ?? new Error("Read failed"));
        reader.readAsText(blob, "utf8");
      });

    it("exportCanvas('png') with exportEmbedScene strips tombstones, invisible elements, and orphaned files with 1-to-1 SVG and exportScene('png') parity", async () => {
      mockHTMLImageElement(80, 80);
      const validPngBlob = await API.loadFile("./fixtures/smiley.png");
      const dataURL = await getDataURL(validPngBlob);

      const liveRect = API.createElement({
        type: "rectangle",
        id: "ui96-live-rect",
        x: 10,
        y: 10,
        width: 100,
        height: 80,
        index: "a0" as FractionalIndex,
      });
      const liveImage = API.createElement({
        type: "image",
        id: "ui96-live-img",
        x: 130,
        y: 10,
        width: 80,
        height: 80,
        fileId: "file_live" as FileId,
        index: "a1" as FractionalIndex,
      });
      const invisibleZeroRect = API.createElement({
        type: "rectangle",
        id: "ui96-zero-rect",
        x: 240,
        y: 10,
        width: 0,
        height: 0,
        index: "a2" as FractionalIndex,
      });
      const emptyText = {
        ...API.createElement({
          type: "text",
          id: "ui96-empty-text",
          x: 260,
          y: 10,
          index: "a3" as FractionalIndex,
        }),
        text: "",
        originalText: "",
        width: 16,
        height: 16,
      };
      const invisibleZeroImage = API.createElement({
        type: "image",
        id: "ui96-zero-img",
        x: 280,
        y: 10,
        width: 0,
        height: 0,
        fileId: "file_invisible" as FileId,
        index: "a4" as FractionalIndex,
      });
      const deletedTombstone = API.createElement({
        type: "rectangle",
        id: "ui96-deleted-rect",
        x: 320,
        y: 10,
        width: 60,
        height: 60,
        isDeleted: true,
        index: "a5" as FractionalIndex,
      });

      const rawElements = [
        liveRect,
        liveImage,
        invisibleZeroRect,
        emptyText,
        invisibleZeroImage,
        deletedTombstone,
      ] as unknown as ExportedElements;

      const files: BinaryFiles = {
        file_live: {
          id: "file_live" as FileId,
          dataURL,
          mimeType: "image/png",
          created: 1,
          lastRetrieved: 1,
        },
        file_invisible: {
          id: "file_invisible" as FileId,
          dataURL,
          mimeType: "image/png",
          created: 1,
          lastRetrieved: 1,
        },
      };

      const appState = {
        ...h.state,
        exportEmbedScene: true,
        viewBackgroundColor: "#f0f8ff",
        gridSize: 25,
        gridStep: 5,
        gridModeEnabled: true,
        scrollX: 123,
        selectedElementIds: { [liveRect.id]: true as const },
      };

      const createCanvasWithValidPng = () => {
        const canvas = h.app.ownerDocument.createElement("canvas");
        canvas.toBlob = (callback) => {
          callback(validPngBlob);
        };
        return canvas;
      };

      let savedPngBlob: Blob | null = null;
      let savedSvgBlob: Blob | null = null;
      const fileSaveSpy = vi
        .spyOn(filesystemModule, "fileSave")
        .mockImplementation(async (blobOrPromise, opts) => {
          const resolvedBlob = await blobOrPromise;
          if (opts.extension === "excalidraw.png") {
            savedPngBlob = resolvedBlob;
          } else if (opts.extension === "excalidraw.svg") {
            savedSvgBlob = resolvedBlob;
          }
          return null;
        });

      let apiPngBlob: Blob;
      try {
        await exportCanvas("png", rawElements, appState, files, {
          exportingFrame: null,
          renderEnvironment: {
            ...h.app.renderEnvironment,
            createCanvas: createCanvasWithValidPng,
          },
        });
        await exportCanvas("svg", rawElements, appState, files, {
          exportingFrame: null,
        });
        apiPngBlob = await exportScene({
          type: "png",
          data: {
            elements: rawElements as readonly NonDeletedExcalidrawElement[],
            appState,
            files,
          },
          config: {
            embedScene: true,
            environment: { createCanvas: createCanvasWithValidPng },
          },
        });
      } finally {
        fileSaveSpy.mockRestore();
        vi.unstubAllGlobals();
      }

      expect(savedPngBlob).not.toBeNull();
      expect(savedSvgBlob).not.toBeNull();

      type DecodedScene = {
        elements: ExcalidrawElement[];
        appState: Record<string, unknown>;
        files: Record<string, unknown>;
      };

      const decodedUiPng = JSON.parse(
        await decodePngMetadata(savedPngBlob!),
      ) as DecodedScene;
      const decodedUiSvg = JSON.parse(
        decodeSvgBase64Payload({ svg: await readBlobText(savedSvgBlob!) }),
      ) as DecodedScene;
      const decodedApiPng = JSON.parse(
        await decodePngMetadata(apiPngBlob),
      ) as DecodedScene;

      expect(decodedUiPng.elements.map((el) => el.id)).toEqual([
        liveRect.id,
        liveImage.id,
      ]);
      expect(Object.keys(decodedUiPng.files)).toEqual(["file_live"]);
      expect(decodedUiPng.appState).toMatchObject({
        viewBackgroundColor: "#f0f8ff",
        gridSize: 25,
        gridStep: 5,
        gridModeEnabled: true,
      });
      expect(decodedUiPng.appState).not.toHaveProperty("scrollX");
      expect(decodedUiPng.appState).not.toHaveProperty("selectedElementIds");

      expect(decodedUiPng.elements).toEqual(decodedUiSvg.elements);
      expect(decodedUiPng.appState).toEqual(decodedUiSvg.appState);
      expect(decodedUiPng.files).toEqual(decodedUiSvg.files);

      expect(decodedUiPng.elements).toEqual(decodedApiPng.elements);
      expect(decodedUiPng.appState).toEqual(decodedApiPng.appState);
      expect(decodedUiPng.files).toEqual(decodedApiPng.files);
    });

    it("resaveAsImageWithScene strips invisible elements and orphaned files for .excalidraw.png with .excalidraw.svg parity", async () => {
      const validPngBlob = await API.loadFile("./fixtures/smiley.png");
      const dataURL = await getDataURL(validPngBlob);

      const liveRect = API.createElement({
        type: "rectangle",
        id: "resave96-live-rect",
        x: 20,
        y: 20,
        width: 120,
        height: 60,
        index: "a0" as FractionalIndex,
      });
      const invisibleRect = API.createElement({
        type: "rectangle",
        id: "resave96-zero-rect",
        x: 200,
        y: 20,
        width: 0,
        height: 0,
        index: "a1" as FractionalIndex,
      });
      const invisibleImage = API.createElement({
        type: "image",
        id: "resave96-zero-img",
        x: 220,
        y: 20,
        width: 0,
        height: 0,
        fileId: "resave_orphan_file" as FileId,
        index: "a2" as FractionalIndex,
      });

      const files: BinaryFiles = {
        resave_orphan_file: {
          id: "resave_orphan_file" as FileId,
          dataURL,
          mimeType: "image/png",
          created: 1,
          lastRetrieved: 1,
        },
      };

      const appState = {
        ...h.state,
        viewBackgroundColor: "#fffce8",
        exportEmbedScene: false,
      };

      const canvasProto = h.app.ownerWindow.HTMLCanvasElement.prototype;
      const origToBlob = canvasProto.toBlob;
      canvasProto.toBlob = function (callback) {
        callback(validPngBlob);
      };

      let resavedPngBlob: Blob | null = null;
      let resavedSvgBlob: Blob | null = null;
      const fileSaveSpy = vi
        .spyOn(filesystemModule, "fileSave")
        .mockImplementation(async (blobOrPromise, opts) => {
          const resolvedBlob = await blobOrPromise;
          if (opts.extension === "excalidraw.png") {
            resavedPngBlob = resolvedBlob;
          } else if (opts.extension === "excalidraw.svg") {
            resavedSvgBlob = resolvedBlob;
          }
          return opts.fileHandle ?? null;
        });

      try {
        const pngHandle = {
          name: "diagram.excalidraw.png",
        } as FileSystemFileHandle;
        const svgHandle = {
          name: "diagram.excalidraw.svg",
        } as FileSystemFileHandle;

        await resaveAsImageWithScene(
          {
            elements: [liveRect, invisibleRect, invisibleImage],
            appState,
            files,
          },
          pngHandle,
          "diagram",
        );
        await resaveAsImageWithScene(
          {
            elements: [liveRect, invisibleRect, invisibleImage],
            appState,
            files,
          },
          svgHandle,
          "diagram",
        );
      } finally {
        fileSaveSpy.mockRestore();
        canvasProto.toBlob = origToBlob;
      }

      expect(resavedPngBlob).not.toBeNull();
      expect(resavedSvgBlob).not.toBeNull();

      type DecodedScene = {
        elements: ExcalidrawElement[];
        appState: Record<string, unknown>;
        files: Record<string, unknown>;
      };

      const decodedPng = JSON.parse(
        await decodePngMetadata(resavedPngBlob!),
      ) as DecodedScene;
      const decodedSvg = JSON.parse(
        decodeSvgBase64Payload({ svg: await readBlobText(resavedSvgBlob!) }),
      ) as DecodedScene;

      expect(decodedPng.elements.map((el) => el.id)).toEqual([liveRect.id]);
      expect(decodedPng.files).toEqual({});
      expect(decodedPng.elements).toEqual(decodedSvg.elements);
      expect(decodedPng.appState).toEqual(decodedSvg.appState);
      expect(decodedPng.files).toEqual(decodedSvg.files);
    });

    it("exportCanvas throws cannotExportEmptyCanvas without calling fileSave when all elements are invisible or deleted", async () => {
      const invisibleRect = API.createElement({
        type: "rectangle",
        id: "empty96-zero-rect",
        x: 10,
        y: 10,
        width: 0,
        height: 0,
        index: "a0" as FractionalIndex,
      });
      const emptyText = {
        ...API.createElement({
          type: "text",
          id: "empty96-empty-text",
          x: 20,
          y: 20,
          index: "a1" as FractionalIndex,
        }),
        text: "",
        originalText: "",
        width: 16,
        height: 16,
      };
      const deletedRect = API.createElement({
        type: "rectangle",
        id: "empty96-deleted-rect",
        x: 30,
        y: 30,
        width: 50,
        height: 50,
        isDeleted: true,
        index: "a2" as FractionalIndex,
      });

      const invisibleOnly = [
        invisibleRect,
        emptyText,
        deletedRect,
      ] as unknown as ExportedElements;

      const fileSaveSpy = vi
        .spyOn(filesystemModule, "fileSave")
        .mockResolvedValue(null);
      try {
        for (const exportType of [
          "png",
          "svg",
          "clipboard",
          "clipboard-svg",
        ] as const) {
          await expect(
            exportCanvas(
              exportType,
              invisibleOnly,
              h.state,
              {},
              {
                exportingFrame: null,
              },
            ),
          ).rejects.toThrow(t("alerts.cannotExportEmptyCanvas"));
        }
        expect(fileSaveSpy).not.toHaveBeenCalled();
      } finally {
        fileSaveSpy.mockRestore();
      }
    });

    it("exportCanvas('clipboard') preserves CANVAS_POSSIBLY_TOO_BIG error handling", async () => {
      const liveRect = API.createElement({
        type: "rectangle",
        id: "clip96-too-big-rect",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        index: "a0" as FractionalIndex,
      });
      const { exportedElements } = prepareElementsForExport(
        [liveRect],
        h.state,
        false,
      );

      const createTooBigCanvas = () => {
        const canvas = h.app.ownerDocument.createElement("canvas");
        canvas.toBlob = (callback) => {
          callback(null);
        };
        return canvas;
      };

      const copySpy = vi
        .spyOn(clipboardModule, "copyBlobToClipboardAsPng")
        .mockImplementation(async (blobOrPromise) => {
          await blobOrPromise;
        });
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

      try {
        await expect(
          exportCanvas(
            "clipboard",
            exportedElements,
            h.state,
            {},
            {
              exportingFrame: null,
              renderEnvironment: {
                ...h.app.renderEnvironment,
                createCanvas: createTooBigCanvas,
              },
            },
          ),
        ).rejects.toThrow(t("canvasError.canvasTooBig"));
      } finally {
        copySpy.mockRestore();
        warnSpy.mockRestore();
      }
    });
  });

  describe("data/blob parseFileContents (#104)", () => {
    it("invokes blob.text() directly when available without falling back to FileReader", async () => {
      const serialized = serializeAsJSON(
        [
          API.createElement({
            type: "rectangle",
            id: "blob104-rect",
            x: 10,
            y: 20,
            width: 80,
            height: 60,
          }),
        ],
        h.state,
        {},
        "local",
      );
      const blob = new h.app.ownerWindow.Blob([serialized], {
        type: "application/json",
      });
      const textSpy = vi.fn().mockResolvedValue(serialized);
      Object.defineProperty(blob, "text", {
        value: textSpy,
        configurable: true,
      });

      const readAsTextSpy = vi.spyOn(
        h.app.ownerWindow.FileReader.prototype,
        "readAsText",
      );
      try {
        const loaded = await loadFromBlob(blob, null, null);
        expect(textSpy).toHaveBeenCalledTimes(1);
        expect(readAsTextSpy).not.toHaveBeenCalled();
        expect(loaded.elements).toHaveLength(1);
        expect(loaded.elements[0].id).toBe("blob104-rect");
      } finally {
        readAsTextSpy.mockRestore();
      }
    });

    it("rejects cleanly on FileReader onerror and onabort when blob.text is unavailable", async () => {
      const FileReaderCtor = h.app.ownerWindow.FileReader;

      // 1. onerror with a concrete reader.error
      const blobErr = new h.app.ownerWindow.Blob(["{}"], {
        type: "application/json",
      });
      Object.defineProperty(blobErr, "text", {
        value: undefined,
        configurable: true,
      });
      const readError = new Error("disk read failure");
      const errSpy = vi
        .spyOn(FileReaderCtor.prototype, "readAsText")
        .mockImplementation(function (this: FileReader) {
          Object.defineProperty(this, "readyState", {
            value: FileReaderCtor.DONE,
            configurable: true,
          });
          Object.defineProperty(this, "result", {
            value: null,
            configurable: true,
          });
          Object.defineProperty(this, "error", {
            value: readError,
            configurable: true,
          });
          this.onerror?.(
            new h.app.ownerWindow.ProgressEvent(
              "error",
            ) as ProgressEvent<FileReader>,
          );
          this.onloadend?.(
            new h.app.ownerWindow.ProgressEvent(
              "loadend",
            ) as ProgressEvent<FileReader>,
          );
        });
      try {
        await expect(loadFromBlob(blobErr, null, null)).rejects.toThrow(
          "disk read failure",
        );
      } finally {
        errSpy.mockRestore();
      }

      // 2. onabort rejects cleanly instead of resolving null / hanging
      const blobAbort = new h.app.ownerWindow.Blob(["{}"], {
        type: "application/json",
      });
      Object.defineProperty(blobAbort, "text", {
        value: undefined,
        configurable: true,
      });
      const abortSpy = vi
        .spyOn(FileReaderCtor.prototype, "readAsText")
        .mockImplementation(function (this: FileReader) {
          Object.defineProperty(this, "readyState", {
            value: FileReaderCtor.DONE,
            configurable: true,
          });
          Object.defineProperty(this, "result", {
            value: null,
            configurable: true,
          });
          this.onabort?.(
            new h.app.ownerWindow.ProgressEvent(
              "abort",
            ) as ProgressEvent<FileReader>,
          );
          this.onloadend?.(
            new h.app.ownerWindow.ProgressEvent(
              "loadend",
            ) as ProgressEvent<FileReader>,
          );
        });
      try {
        await expect(loadFromBlob(blobAbort, null, null)).rejects.toThrow(
          "Blob read aborted",
        );
      } finally {
        abortSpy.mockRestore();
      }

      // 3. onload success path when blob.text is unavailable
      const serializedFallback = serializeAsJSON(
        [
          API.createElement({
            type: "rectangle",
            id: "blob104-fallback-rect",
            x: 15,
            y: 25,
            width: 70,
            height: 50,
          }),
        ],
        h.state,
        {},
        "local",
      );
      const blobFallback = new h.app.ownerWindow.Blob([serializedFallback], {
        type: "application/json",
      });
      Object.defineProperty(blobFallback, "text", {
        value: undefined,
        configurable: true,
      });
      const loadedFallback = await loadFromBlob(blobFallback, null, null);
      expect(loadedFallback.elements).toHaveLength(1);
      expect(loadedFallback.elements[0].id).toBe("blob104-fallback-rect");
    });
  });

  describe("PNG/SVG metadata & SVG export hardening (#107)", () => {
    it("decodes PNG scene metadata when preceded by unrelated or malformed tEXt chunks", async () => {
      const basePng = await API.loadFile("./fixtures/smiley.png");
      const baseChunks = decodePng(
        new Uint8Array(await blobToArrayBuffer(basePng)),
      );
      const softwareChunk = tEXt.encode("Software", "ImageMagick");
      // Malformed tEXt chunk missing NUL separator causes png-chunk-text.decode to throw
      const malformedChunk = {
        name: "tEXt" as const,
        data: new Uint8Array([0x42, 0x41, 0x44]),
      };
      const iendIdx = baseChunks.findIndex(
        (c) => (c.name as string) === "IEND",
      );
      baseChunks.splice(iendIdx, 0, softwareChunk, malformedChunk);
      const pngWithPrecedingText = new Blob([encodePng(baseChunks)], {
        type: MIME_TYPES.png,
      });

      const sceneElements = [
        API.createElement({
          type: "rectangle",
          id: "png107-multi-text-rect",
          x: 10,
          y: 20,
          width: 80,
          height: 40,
        }),
      ];
      const embeddedPng = await encodePngMetadata({
        blob: pngWithPrecedingText,
        metadata: serializeAsJSON(sceneElements, h.state, {}, "local"),
      });

      const decoded = JSON.parse(await decodePngMetadata(embeddedPng));
      expect(decoded.elements.map((el: ExcalidrawElement) => el.id)).toEqual([
        "png107-multi-text-rect",
      ]);

      const loaded = await loadFromBlob(embeddedPng, null, null);
      expect(loaded.elements.map((el) => el.id)).toEqual([
        "png107-multi-text-rect",
      ]);
    });

    it("dedupes prior Excalidraw tEXt chunks on re-encode while preserving unrelated tEXt chunks", async () => {
      const basePng = await API.loadFile("./fixtures/smiley.png");
      const baseChunks = decodePng(
        new Uint8Array(await blobToArrayBuffer(basePng)),
      );
      const iendIdx = baseChunks.findIndex(
        (c) => (c.name as string) === "IEND",
      );
      baseChunks.splice(iendIdx, 0, tEXt.encode("Software", "Photoshop"));
      const pngWithSoftware = new Blob([encodePng(baseChunks)], {
        type: MIME_TYPES.png,
      });

      const scene1 = serializeAsJSON(
        [API.createElement({ type: "rectangle", id: "png107-scene-v1" })],
        h.state,
        {},
        "local",
      );
      const scene2 = serializeAsJSON(
        [API.createElement({ type: "ellipse", id: "png107-scene-v2" })],
        h.state,
        {},
        "local",
      );

      const encodedV1 = await encodePngMetadata({
        blob: pngWithSoftware,
        metadata: scene1,
      });
      const encodedV2 = await encodePngMetadata({
        blob: encodedV1,
        metadata: scene2,
      });

      // Re-encoded PNG must decode the NEW scene (v2), not stale v1
      const decodedV2 = JSON.parse(await decodePngMetadata(encodedV2));
      expect(decodedV2.elements.map((el: ExcalidrawElement) => el.id)).toEqual([
        "png107-scene-v2",
      ]);

      // Exactly 1 Excalidraw tEXt chunk, Software chunk preserved, IEND remains last
      const resultChunks = decodePng(
        new Uint8Array(await blobToArrayBuffer(encodedV2)),
      );
      expect(resultChunks[resultChunks.length - 1].name).toBe("IEND");
      const decodedTextChunks = resultChunks
        .filter((c) => c.name === "tEXt")
        .map((c) => tEXt.decode(c.data));
      expect(
        decodedTextChunks.filter((c) => c.keyword === MIME_TYPES.excalidraw),
      ).toHaveLength(1);
      expect(decodedTextChunks).toContainEqual({
        keyword: "Software",
        text: "Photoshop",
      });

      // Legacy PNG containing two Excalidraw tEXt chunks should decode the latest (last) chunk
      const legacyChunks = decodePng(
        new Uint8Array(await blobToArrayBuffer(encodedV1)),
      );
      const v2Chunk = resultChunks.find(
        (c) =>
          c.name === "tEXt" &&
          tEXt.decode(c.data).keyword === MIME_TYPES.excalidraw,
      )!;
      const legacyIend = legacyChunks.findIndex(
        (c) => (c.name as string) === "IEND",
      );
      legacyChunks.splice(legacyIend, 0, v2Chunk);
      const legacyPng = new Blob([encodePng(legacyChunks)], {
        type: MIME_TYPES.png,
      });
      const decodedLegacy = JSON.parse(await decodePngMetadata(legacyPng));
      expect(
        decodedLegacy.elements.map((el: ExcalidrawElement) => el.id),
      ).toEqual(["png107-scene-v2"]);
    });

    it("throws INVALID cleanly on primitive JSON payloads in PNG tEXt and SVG metadata", async () => {
      const basePng = await API.loadFile("./fixtures/smiley.png");
      const baseBytes = new Uint8Array(await blobToArrayBuffer(basePng));

      for (const primitiveJson of ["null", '"hello"', "123", "true", "[]"]) {
        // PNG tEXt chunk with primitive JSON
        const chunks = decodePng(baseBytes);
        const iendIdx = chunks.findIndex((c) => (c.name as string) === "IEND");
        chunks.splice(
          iendIdx,
          0,
          tEXt.encode(MIME_TYPES.excalidraw, primitiveJson),
        );
        const badPng = new Blob([encodePng(chunks)], { type: MIME_TYPES.png });
        await expect(decodePngMetadata(badPng)).rejects.toThrow("INVALID");

        // SVG metadata payload with primitive JSON
        const encodedBase64 = stringToBase64(primitiveJson, true);
        const badSvg = `<svg><metadata><!-- payload-type:${MIME_TYPES.excalidraw} --><!-- payload-version:2 --><!-- payload-start -->${encodedBase64}<!-- payload-end --></metadata></svg>`;
        expect(() => decodeSvgBase64Payload({ svg: badSvg })).toThrow(
          "INVALID",
        );
      }

      // loadFromBlob maps INVALID cleanly to ImageSceneDataError(IMAGE_NOT_CONTAINS_SCENE_DATA)
      const nullChunks = decodePng(baseBytes);
      const iendIdx = nullChunks.findIndex(
        (c) => (c.name as string) === "IEND",
      );
      nullChunks.splice(iendIdx, 0, tEXt.encode(MIME_TYPES.excalidraw, "null"));
      const nullPng = new Blob([encodePng(nullChunks)], {
        type: MIME_TYPES.png,
      });
      await expect(loadFromBlob(nullPng, null, null)).rejects.toThrow(
        ImageSceneDataError,
      );
      await expect(loadFromBlob(nullPng, null, null)).rejects.toMatchObject({
        code: "IMAGE_NOT_CONTAINS_SCENE_DATA",
      });
    });

    it("decodes multiline and whitespace-wrapped SVG base64 payloads", () => {
      const metadataElement = document.createElementNS(SVG_NS, "metadata");
      encodeSvgBase64Payload({
        metadataElement,
        payload: serializeAsJSON(testElements, h.state, {}, "local"),
      });

      const rawMarkup = metadataElement.innerHTML;
      const match = rawMarkup.match(
        /<!-- payload-start -->([\s\S]+?)<!-- payload-end -->/,
      );
      expect(match).not.toBeNull();
      const base64 = match![1];
      const wrappedBase64 = base64.replace(/(.{24})/g, "$1\n    ");
      const prettySvg = `<svg>\n  <metadata>\n    <!-- payload-type:${MIME_TYPES.excalidraw} -->\n    <!-- payload-version:2 -->\n    <!-- payload-start -->\n    ${wrappedBase64}\n    <!-- payload-end -->\n  </metadata>\n</svg>`;

      const decoded = JSON.parse(decodeSvgBase64Payload({ svg: prettySvg }));
      expect(decoded.elements).toEqual([
        expect.objectContaining({ type: "text", text: "😀" }),
      ]);

      // Whitespace-only payload must throw INVALID cleanly
      const emptySvg = `<svg><metadata><!-- payload-type:${MIME_TYPES.excalidraw} --><!-- payload-version:2 --><!-- payload-start -->\n   \n<!-- payload-end --></metadata></svg>`;
      expect(() => decodeSvgBase64Payload({ svg: emptySvg })).toThrow(
        "INVALID",
      );
    });

    it("populates embedsValidationStatus for iframe-like elements and emits frame clipPath rotation in degrees", async () => {
      const rotatedFrame = API.createElement({
        type: "frame",
        id: "svg107-rotated-frame",
        x: 10,
        y: 20,
        width: 200,
        height: 100,
        angle: Math.PI / 2,
      });
      const unrotatedFrame = API.createElement({
        type: "frame",
        id: "svg107-flat-frame",
        x: 250,
        y: 20,
        width: 120,
        height: 80,
        angle: 0,
      });
      const embeddable = {
        ...API.createElement({
          type: "embeddable",
          id: "svg107-embeddable",
          x: 30,
          y: 30,
          width: 100,
          height: 60,
        }),
        link: "https://example.com",
      };
      const iframe = API.createElement({
        type: "iframe",
        id: "svg107-iframe",
        x: 260,
        y: 30,
        width: 100,
        height: 60,
      });

      const renderSpy = vi.spyOn(staticSvgSceneModule, "renderSceneToSvg");
      try {
        const svg = await exportScene({
          type: "svg",
          data: {
            elements: [rotatedFrame, unrotatedFrame, embeddable, iframe],
            appState: { ...h.state, viewBackgroundColor: "#ffffff" },
            files: {},
          },
          config: { renderEmbeddables: true },
        });

        expect(renderSpy).toHaveBeenCalledTimes(1);
        const renderConfig = renderSpy.mock.calls[0][5];
        expect(renderConfig.embedsValidationStatus.get(embeddable.id)).toBe(
          true,
        );
        expect(renderConfig.embedsValidationStatus.get(iframe.id)).toBe(true);
        expect(renderConfig.embedsValidationStatus.has(rotatedFrame.id)).toBe(
          false,
        );
        expect(renderConfig.embedsValidationStatus.has(unrotatedFrame.id)).toBe(
          false,
        );

        const rotatedClipRect = svg.querySelector(
          `clipPath[id="${rotatedFrame.id}"] rect`,
        );
        expect(rotatedClipRect).not.toBeNull();
        expect(rotatedClipRect!.getAttribute("transform")).toContain(
          "rotate(90 ",
        );

        const flatClipRect = svg.querySelector(
          `clipPath[id="${unrotatedFrame.id}"] rect`,
        );
        expect(flatClipRect).not.toBeNull();
        expect(flatClipRect!.getAttribute("transform")).toContain("rotate(0 ");

        // When renderEmbeddables is false, embedsValidationStatus remains empty
        renderSpy.mockClear();
        await exportScene({
          type: "svg",
          data: {
            elements: [rotatedFrame, embeddable, iframe],
            appState: { ...h.state, viewBackgroundColor: "#ffffff" },
            files: {},
          },
          config: { renderEmbeddables: false },
        });
        expect(renderSpy.mock.calls[0][5].embedsValidationStatus.size).toBe(0);
      } finally {
        renderSpy.mockRestore();
      }
    });
  });
});
