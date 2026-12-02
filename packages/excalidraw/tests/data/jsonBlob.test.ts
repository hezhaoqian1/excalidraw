import { EXPORT_DATA_TYPES, MIME_TYPES, SVG_NS } from "@excalidraw/common";
import { vi } from "vitest";

import type { FileId } from "@excalidraw/element/types";

import { getDefaultAppState } from "../../appState";
import {
  blobToArrayBuffer,
  dataURLToFile,
  getDataURL,
  getFileHandleType,
  getMimeType,
  ImageURLToFile,
  isImageFileHandle,
  isSupportedImageFileType,
  loadFromBlob,
  normalizeFile,
  resizeImageFile,
} from "../../data/blob";
import {
  isValidExcalidrawData,
  isValidLibrary,
  serializeAsJSON,
} from "../../data/json";
import { encodeSvgBase64Payload } from "../../scene/export";
import { API } from "../helpers/api";

import type { BinaryFiles, DataURL } from "../../types";

describe("Wave 12 #113: json.ts validation & prototype-key hardening", () => {
  it("isValidExcalidrawData validates elements, appState, and files independently", () => {
    // Valid payloads
    expect(isValidExcalidrawData({ type: EXPORT_DATA_TYPES.excalidraw })).toBe(
      true,
    );
    expect(
      isValidExcalidrawData({
        type: EXPORT_DATA_TYPES.excalidraw,
        elements: [],
        appState: {},
        files: {},
      }),
    ).toBe(true);
    expect(
      isValidExcalidrawData({
        type: EXPORT_DATA_TYPES.excalidraw,
        elements: null,
        appState: null,
        files: null,
      }),
    ).toBe(true);

    // Omitted elements MUST still validate appState and files
    expect(
      isValidExcalidrawData({
        type: EXPORT_DATA_TYPES.excalidraw,
        appState: "bad",
      }),
    ).toBe(false);
    expect(
      isValidExcalidrawData({
        type: EXPORT_DATA_TYPES.excalidraw,
        appState: [],
      }),
    ).toBe(false);
    expect(
      isValidExcalidrawData({
        type: EXPORT_DATA_TYPES.excalidraw,
        files: "bad",
      }),
    ).toBe(false);
    expect(
      isValidExcalidrawData({
        type: EXPORT_DATA_TYPES.excalidraw,
        files: [],
      }),
    ).toBe(false);

    // Invalid elements / appState / files even when other fields are valid
    expect(
      isValidExcalidrawData({
        type: EXPORT_DATA_TYPES.excalidraw,
        elements: [],
        appState: [],
      }),
    ).toBe(false);
    expect(
      isValidExcalidrawData({
        type: EXPORT_DATA_TYPES.excalidraw,
        elements: [],
        files: [],
      }),
    ).toBe(false);
    expect(
      isValidExcalidrawData({
        type: EXPORT_DATA_TYPES.excalidraw,
        elements: "",
      }),
    ).toBe(false);
    expect(
      isValidExcalidrawData({
        type: EXPORT_DATA_TYPES.excalidraw,
        elements: {},
      }),
    ).toBe(false);
    expect(isValidExcalidrawData(null)).toBe(false);
    expect(isValidExcalidrawData([])).toBe(false);
    expect(isValidExcalidrawData("excalidraw")).toBe(false);
  });

  it("isValidLibrary rejects malformed v1/v2 payloads and accepts valid v1/v2 libraries", () => {
    expect(
      isValidLibrary({
        type: EXPORT_DATA_TYPES.excalidrawLibrary,
        version: 2,
        libraryItems: [],
      }),
    ).toBe(true);
    expect(
      isValidLibrary({
        type: EXPORT_DATA_TYPES.excalidrawLibrary,
        version: 1,
        library: [],
      }),
    ).toBe(true);

    expect(
      isValidLibrary({
        type: EXPORT_DATA_TYPES.excalidrawLibrary,
        version: 2,
        libraryItems: "bad",
      }),
    ).toBe(false);
    expect(
      isValidLibrary({
        type: EXPORT_DATA_TYPES.excalidrawLibrary,
        version: 1,
        library: "bad",
      }),
    ).toBe(false);
    expect(
      isValidLibrary({
        type: EXPORT_DATA_TYPES.excalidrawLibrary,
        version: 2,
      }),
    ).toBe(false);
    expect(
      isValidLibrary({
        type: EXPORT_DATA_TYPES.excalidrawLibrary,
        version: 1,
      }),
    ).toBe(false);
    expect(
      isValidLibrary({
        type: EXPORT_DATA_TYPES.excalidrawLibrary,
        version: 2,
        libraryItems: [],
        library: "bad",
      }),
    ).toBe(false);
    expect(isValidLibrary(null)).toBe(false);
    expect(isValidLibrary([])).toBe(false);
  });

  it("serializeAsJSON does not leak prototype properties for inherited or prototype-named fileIds", () => {
    const protoImageEl = API.createElement({
      type: "image",
      id: "proto-img",
      fileId: "toString" as FileId,
    });
    const inheritedImageEl = API.createElement({
      type: "image",
      id: "inherited-img",
      fileId: "inheritedFile" as FileId,
    });
    const filesWithProto = Object.create({
      inheritedFile: {
        id: "inheritedFile",
        mimeType: MIME_TYPES.png,
        dataURL: "data:image/png;base64,AA==",
        created: 1,
      },
    }) as BinaryFiles;
    const serialized = serializeAsJSON(
      [protoImageEl, inheritedImageEl],
      getDefaultAppState(),
      filesWithProto,
      "local",
    );
    const parsed = JSON.parse(serialized) as { files: Record<string, unknown> };
    expect(Object.keys(parsed.files)).toEqual([]);
  });
});

describe("Wave 12 #113: blob.ts MIME normalization, extensions, GIF87a, FileReader, and dataURLToFile", () => {
  it("normalizes MIME parameters and casing across image type checks, resizeImageFile, ImageURLToFile, and SVG scene loading", async () => {
    expect(isSupportedImageFileType("image/svg+xml;charset=utf-8")).toBe(true);
    expect(isSupportedImageFileType("IMAGE/PNG")).toBe(true);
    expect(isSupportedImageFileType("image/jpeg; quality=90")).toBe(true);
    expect(isSupportedImageFileType("text/plain;charset=utf-8")).toBe(false);
    expect(isSupportedImageFileType("")).toBe(false);
    expect(isSupportedImageFileType(null)).toBe(false);

    // resizeImageFile skips SVG even when MIME type includes charset parameter
    const svgWithCharset = new File(["<svg></svg>"], "icon.svg", {
      type: "image/svg+xml;charset=utf-8",
    });
    const resizedSvg = await resizeImageFile(svgWithCharset, {
      maxWidthOrHeight: 100,
    });
    expect(resizedSvg).toBe(svgWithCharset);

    // ImageURLToFile accepts parameterized/uppercase MIME and normalizes created File.type
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({
        ok: true,
        blob: async () =>
          new Blob(["<svg></svg>"], { type: "image/svg+xml;charset=utf-8" }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        blob: async () =>
          ({
            type: "IMAGE/PNG",
            arrayBuffer: async () => new ArrayBuffer(4),
          } as unknown as Blob),
      } as unknown as Response);

    try {
      const svgFile = await ImageURLToFile(
        "https://example.com/a.svg",
        "a.svg",
      );
      expect(svgFile?.type).toBe(MIME_TYPES.svg);

      const pngFile = await ImageURLToFile(
        "https://example.com/b.png",
        "b.png",
      );
      expect(pngFile?.type).toBe(MIME_TYPES.png);
    } finally {
      fetchSpy.mockRestore();
    }

    // loadFromBlob decodes embedded scene from SVG blob with ;charset=utf-8 parameter & uppercase MIME
    const rect = API.createElement({ type: "rectangle", id: "svg-scene-rect" });
    const payload = serializeAsJSON([rect], getDefaultAppState(), {}, "local");
    const svgRoot = document.createElementNS(SVG_NS, "svg");
    const metadataElement = document.createElementNS(
      SVG_NS,
      "metadata",
    ) as SVGMetadataElement;
    encodeSvgBase64Payload({ payload, metadataElement });
    svgRoot.appendChild(metadataElement);
    const svgWithScene = svgRoot.outerHTML;

    const svgBlobWithCharset = new Blob([svgWithScene], {
      type: "image/svg+xml;charset=utf-8",
    });
    const loadedCharset = await loadFromBlob(svgBlobWithCharset, null, null);
    expect(loadedCharset.elements.map((el) => el.id)).toEqual([
      "svg-scene-rect",
    ]);

    const svgBlobUpper = {
      type: "IMAGE/SVG+XML",
      text: async () => svgWithScene,
    } as unknown as Blob;
    const loadedUpper = await loadFromBlob(svgBlobUpper, null, null);
    expect(loadedUpper.elements.map((el) => el.id)).toEqual(["svg-scene-rect"]);
  });

  it("matches extensions case-insensitively and normalizes GIF87a + uppercase/parameterized image files", async () => {
    expect(getMimeType("SCENE.EXCALIDRAW")).toBe(MIME_TYPES.json);
    expect(getMimeType("DATA.JSON")).toBe(MIME_TYPES.json);
    expect(getMimeType("PHOTO.PNG")).toBe(MIME_TYPES.png);
    expect(getMimeType("PIC.JPG")).toBe(MIME_TYPES.jpg);
    expect(getMimeType("PIC.JPEG")).toBe(MIME_TYPES.jpg);
    expect(getMimeType("ICON.SVG")).toBe(MIME_TYPES.svg);
    expect(getMimeType("PACK.EXCALIDRAWLIB")).toBe(MIME_TYPES.excalidrawlib);
    expect(
      getMimeType(
        new Blob(["<svg/>"], { type: "image/svg+xml;charset=utf-8" }),
      ),
    ).toBe(MIME_TYPES.svg);

    const pngHandle = { name: "DIAGRAM.PNG" } as FileSystemFileHandle;
    const svgHandle = { name: "Icon.SVG" } as FileSystemFileHandle;
    const excalidrawHandle = {
      name: "Board.EXCALIDRAW",
    } as FileSystemFileHandle;
    const jsonHandle = { name: "Board.JSON" } as FileSystemFileHandle;

    expect(getFileHandleType(pngHandle)).toBe("png");
    expect(isImageFileHandle(pngHandle)).toBe(true);
    expect(getFileHandleType(svgHandle)).toBe("svg");
    expect(isImageFileHandle(svgHandle)).toBe(true);
    expect(getFileHandleType(excalidrawHandle)).toBe("excalidraw");
    expect(isImageFileHandle(excalidrawHandle)).toBe(false);
    expect(getFileHandleType(jsonHandle)).toBe("json");

    // Case-insensitive .excalidraw / .excalidrawlib normalization
    const libFile = await normalizeFile(
      new File(["{}"], "MY_PACK.EXCALIDRAWLIB", { type: "" }),
    );
    expect(libFile.type).toBe(MIME_TYPES.excalidrawlib);

    const sceneFile = await normalizeFile(
      new File(["{}"], "BOARD.EXCALIDRAW", { type: "" }),
    );
    expect(sceneFile.type).toBe(MIME_TYPES.excalidraw);

    // GIF87a magic bytes detection ("GIF87a" = 71 73 70 56 55 97)
    const gif87aBytes = new Uint8Array([71, 73, 70, 56, 55, 97, 1, 0, 1, 0]);
    const gif87aFile = await normalizeFile(
      new File([gif87aBytes], "legacy.gif", { type: MIME_TYPES.png }),
    );
    expect(gif87aFile.type).toBe(MIME_TYPES.gif);

    // SVG with charset parameter normalized cleanly
    const svgParamFile = await normalizeFile(
      new File(["<svg></svg>"], "icon.SVG", {
        type: "image/svg+xml;charset=utf-8",
      }),
    );
    expect(svgParamFile.type).toBe(MIME_TYPES.svg);
  });

  it("blobToArrayBuffer checks typeof arrayBuffer === 'function' and both blobToArrayBuffer/getDataURL reject on FileReader error or abort", async () => {
    const originalFileReader = globalThis.FileReader;

    class MockFileReader {
      public result: ArrayBuffer | string | null = null;
      public error: DOMException | null = null;
      public onload: ((ev: ProgressEvent<FileReader>) => void) | null = null;
      public onerror: ((ev: ProgressEvent<FileReader>) => void) | null = null;
      public onabort: ((ev: ProgressEvent<FileReader>) => void) | null = null;

      public static mode: "ok" | "error" | "abort" = "ok";

      public readAsArrayBuffer() {
        queueMicrotask(() => {
          if (MockFileReader.mode === "error") {
            this.error = new DOMException("Read failed", "NotReadableError");
            this.onerror?.({} as ProgressEvent<FileReader>);
          } else if (MockFileReader.mode === "abort") {
            this.onabort?.({} as ProgressEvent<FileReader>);
          } else {
            this.result = new Uint8Array([1, 2, 3]).buffer;
            this.onload?.({
              target: this,
            } as unknown as ProgressEvent<FileReader>);
          }
        });
      }

      public readAsDataURL() {
        queueMicrotask(() => {
          if (MockFileReader.mode === "abort") {
            this.onabort?.({} as ProgressEvent<FileReader>);
          } else {
            this.result = "data:text/plain;base64,AQID";
            this.onload?.({
              target: this,
            } as unknown as ProgressEvent<FileReader>);
          }
        });
      }
    }

    globalThis.FileReader = MockFileReader as unknown as typeof FileReader;

    try {
      // Blob-like object with `{ arrayBuffer: undefined }` must fall back to FileReader
      const blobWithUndefinedMethod = {
        arrayBuffer: undefined,
      } as unknown as Blob;

      MockFileReader.mode = "ok";
      const buf = await blobToArrayBuffer(blobWithUndefinedMethod);
      expect(Array.from(new Uint8Array(buf))).toEqual([1, 2, 3]);

      MockFileReader.mode = "error";
      await expect(blobToArrayBuffer(blobWithUndefinedMethod)).rejects.toThrow(
        "Read failed",
      );

      MockFileReader.mode = "abort";
      await expect(blobToArrayBuffer(blobWithUndefinedMethod)).rejects.toThrow(
        "Blob read aborted",
      );

      MockFileReader.mode = "abort";
      await expect(getDataURL(blobWithUndefinedMethod)).rejects.toThrow(
        "Blob read aborted",
      );
    } finally {
      globalThis.FileReader = originalFileReader;
    }
  });

  it("dataURLToFile validates malformed dataURLs and decodes both base64 and non-base64 URI payloads", async () => {
    expect(() => dataURLToFile("not-a-data-url" as DataURL)).toThrow(
      "Invalid dataURL",
    );
    expect(() => dataURLToFile("https://example.com/a.png" as DataURL)).toThrow(
      "Invalid dataURL",
    );
    expect(() => dataURLToFile("data:image/png;base64" as DataURL)).toThrow(
      "Invalid dataURL",
    );
    expect(() =>
      dataURLToFile("data:text/plain;base64,@@@invalid@@@" as DataURL),
    ).toThrow("Invalid dataURL");
    expect(() => dataURLToFile("data:text/plain,%E0%A4%A" as DataURL)).toThrow(
      "Invalid dataURL",
    );

    // Base64 payload with extra parameter & uppercase MIME
    const b64File = dataURLToFile(
      "data:IMAGE/PNG;charset=utf-8;base64,SGVsbG8=" as DataURL,
      "hello.png",
    );
    expect(b64File.name).toBe("hello.png");
    expect(b64File.type).toBe(MIME_TYPES.png);
    expect(new TextDecoder().decode(await blobToArrayBuffer(b64File))).toBe(
      "Hello",
    );

    // Non-base64 URI-encoded SVG payload
    const svgFile = dataURLToFile(
      "data:image/svg+xml;charset=utf-8,%3Csvg%3E%3Crect%2F%3E%3C%2Fsvg%3E" as DataURL,
      "icon.svg",
    );
    expect(svgFile.name).toBe("icon.svg");
    expect(svgFile.type).toBe(MIME_TYPES.svg);
    expect(new TextDecoder().decode(await blobToArrayBuffer(svgFile))).toBe(
      "<svg><rect/></svg>",
    );
  });
});
