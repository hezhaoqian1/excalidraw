import { EXPORT_DATA_TYPES, MIME_TYPES } from "@excalidraw/common";
import { vi } from "vitest";

import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";

import {
  copyBlobToClipboardAsPng,
  createPasteEvent,
  parseClipboard,
  parseDataTransferEvent,
  readSystemClipboard,
  serializeAsClipboardJSON,
} from "./clipboard";
import { API } from "./tests/helpers/api";

import type { BinaryFiles } from "./types";

describe("parseClipboard()", () => {
  it("should parse JSON as plaintext if not excalidraw-api/clipboard data", async () => {
    let text;
    let clipboardData;
    // -------------------------------------------------------------------------

    text = "123";
    clipboardData = await parseClipboard(
      await parseDataTransferEvent(
        createPasteEvent({ types: { "text/plain": text } }),
      ),
    );
    expect(clipboardData.text).toBe(text);

    // -------------------------------------------------------------------------

    text = "[123]";
    clipboardData = await parseClipboard(
      await parseDataTransferEvent(
        createPasteEvent({ types: { "text/plain": text } }),
      ),
    );
    expect(clipboardData.text).toBe(text);

    // -------------------------------------------------------------------------

    text = JSON.stringify({ val: 42 });
    clipboardData = await parseClipboard(
      await parseDataTransferEvent(
        createPasteEvent({ types: { "text/plain": text } }),
      ),
    );
    expect(clipboardData.text).toBe(text);
  });

  it("should parse valid excalidraw JSON if inside text/plain", async () => {
    const rect = API.createElement({ type: "rectangle" });

    const json = serializeAsClipboardJSON({ elements: [rect], files: null });
    const clipboardData = await parseClipboard(
      await parseDataTransferEvent(
        createPasteEvent({
          types: {
            "text/plain": json,
          },
        }),
      ),
    );
    expect(clipboardData.elements).toEqual([rect]);
  });

  it("should parse valid excalidraw JSON if inside text/html", async () => {
    const rect = API.createElement({ type: "rectangle" });

    let json;
    let clipboardData;
    // -------------------------------------------------------------------------
    json = serializeAsClipboardJSON({ elements: [rect], files: null });
    clipboardData = await parseClipboard(
      await parseDataTransferEvent(
        createPasteEvent({
          types: {
            "text/html": json,
          },
        }),
      ),
    );
    expect(clipboardData.elements).toEqual([rect]);
    // -------------------------------------------------------------------------
    json = serializeAsClipboardJSON({ elements: [rect], files: null });
    clipboardData = await parseClipboard(
      await parseDataTransferEvent(
        createPasteEvent({
          types: {
            "text/html": `<div> ${json}</div>`,
          },
        }),
      ),
    );
    expect(clipboardData.elements).toEqual([rect]);
    // -------------------------------------------------------------------------
  });

  it("should parse <image> `src` urls out of text/html", async () => {
    let clipboardData;
    // -------------------------------------------------------------------------
    clipboardData = await parseClipboard(
      await parseDataTransferEvent(
        createPasteEvent({
          types: {
            "text/html": `<img src="https://example.com/image.png" />`,
          },
        }),
      ),
    );
    expect(clipboardData.mixedContent).toEqual([
      {
        type: "imageUrl",
        value: "https://example.com/image.png",
      },
    ]);
    // -------------------------------------------------------------------------
    clipboardData = await parseClipboard(
      await parseDataTransferEvent(
        createPasteEvent({
          types: {
            "text/html": `<div><img src="https://example.com/image.png" /></div><a><img src="https://example.com/image2.png" /></a>`,
          },
        }),
      ),
    );
    expect(clipboardData.mixedContent).toEqual([
      {
        type: "imageUrl",
        value: "https://example.com/image.png",
      },
      {
        type: "imageUrl",
        value: "https://example.com/image2.png",
      },
    ]);
  });

  it("should parse text content alongside <image> `src` urls out of text/html", async () => {
    const clipboardData = await parseClipboard(
      await parseDataTransferEvent(
        createPasteEvent({
          types: {
            "text/html": `<a href="https://example.com">hello </a><div><img src="https://example.com/image.png" /></div><b>my friend!</b>`,
          },
        }),
      ),
    );
    expect(clipboardData.mixedContent).toEqual([
      {
        type: "text",
        // trimmed
        value: "hello",
      },
      {
        type: "imageUrl",
        value: "https://example.com/image.png",
      },
      {
        type: "text",
        value: "my friend!",
      },
    ]);
  });
});

describe("Wave 12 #114: clipboard.ts hardening", () => {
  describe("serializeAsClipboardJSON", () => {
    it("strips dangling frameId when copying a frame child without its frame, preserves frameId when copying both, and guards prototype file keys", () => {
      const frame = API.createElement({ type: "frame", id: "frame-114" });
      const child = API.createElement({
        type: "rectangle",
        id: "child-114",
        frameId: frame.id,
      });

      // Copying child WITHOUT its frame -> strips frameId without mutating original
      const childOnlyParsed = JSON.parse(
        serializeAsClipboardJSON({ elements: [child], files: null }),
      ) as { elements: ExcalidrawElement[] };
      expect(childOnlyParsed.elements).toHaveLength(1);
      expect(childOnlyParsed.elements[0].frameId).toBeNull();
      expect(child.frameId).toBe(frame.id);

      // Copying BOTH frame and child -> preserves frameId
      const bothParsed = JSON.parse(
        serializeAsClipboardJSON({ elements: [frame, child], files: null }),
      ) as { elements: ExcalidrawElement[] };
      expect(bothParsed.elements).toHaveLength(2);
      expect(bothParsed.elements[1].frameId).toBe(frame.id);

      // Copying a soft-deleted frame with child -> strips frameId
      const deletedFrame = { ...frame, isDeleted: true };
      const deletedFrameParsed = JSON.parse(
        serializeAsClipboardJSON({
          elements: [deletedFrame as unknown as typeof frame, child],
          files: null,
        }),
      ) as { elements: ExcalidrawElement[] };
      expect(deletedFrameParsed.elements[1].frameId).toBeNull();

      // Prototype-inherited file entries must never leak into serialized files
      const protoImage = API.createElement({
        type: "image",
        id: "img-proto-114",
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
      const protoParsed = JSON.parse(
        serializeAsClipboardJSON({
          elements: [protoImage],
          files: filesWithProto,
        }),
      ) as { files: Record<string, unknown> };
      expect(Object.keys(protoParsed.files)).toEqual([]);
    });
  });

  describe("parseHTMLTree via parseClipboard", () => {
    it("skips style/script/noscript/template/head/title tags and validates http(s):// image URLs case-insensitively", async () => {
      const htmlWithNoiseAndImages =
        "<div>" +
        "<title>Ignored Title</title>" +
        "<style>.foo { color: red; }</style>" +
        "<script>alert('xss')</script>" +
        "<noscript>No JS</noscript>" +
        "<template><p>Hidden template</p></template>" +
        "<p>Visible text</p>" +
        '<img src="  HTTPS://example.com/upper.png  " />' +
        '<img src="http://example.com/lower.png" />' +
        '<img src="httpfoo:bar" />' +
        '<img src="http-evil:payload" />' +
        '<img src="data:image/png;base64,AA==" />' +
        "</div>";

      const mixedData = await parseClipboard(
        await parseDataTransferEvent(
          createPasteEvent({
            types: {
              "text/html": htmlWithNoiseAndImages,
            },
          }),
        ),
      );

      expect(mixedData.mixedContent).toEqual([
        { type: "text", value: "Visible text" },
        { type: "imageUrl", value: "HTTPS://example.com/upper.png" },
        { type: "imageUrl", value: "http://example.com/lower.png" },
      ]);

      // Pure text HTML with style/script inside body must paste only visible text (no CSS/JS)
      const textOnlyData = await parseClipboard(
        await parseDataTransferEvent(
          createPasteEvent({
            types: {
              "text/html":
                "<div><style>body{margin:0}</style><script>bad()</script><p>Clean</p></div>",
            },
          }),
        ),
      );
      expect(textOnlyData).toEqual({ text: "Clean" });

      // Cross-realm <img> (does not satisfy instanceof HTMLImageElement) is still extracted
      const parseFromStringSpy = vi
        .spyOn(DOMParser.prototype, "parseFromString")
        .mockReturnValueOnce({
          body: {
            childNodes: [
              {
                nodeType: 1,
                tagName: "IMG",
                childNodes: [],
                getAttribute: (attr: string) =>
                  attr === "src" ? "https://example.com/foreign.png" : null,
              },
            ],
          },
        } as unknown as Document);

      try {
        const foreignData = await parseClipboard(
          await parseDataTransferEvent(
            createPasteEvent({
              types: { "text/html": "<img />" },
            }),
          ),
        );
        expect(foreignData.mixedContent).toEqual([
          { type: "imageUrl", value: "https://example.com/foreign.png" },
        ]);
      } finally {
        parseFromStringSpy.mockRestore();
      }
    });
  });

  describe("readSystemClipboard", () => {
    const originalClipboardDescriptor = Object.getOwnPropertyDescriptor(
      navigator,
      "clipboard",
    );

    const setNavigatorClipboard = (value: unknown) => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        writable: true,
        value,
      });
    };

    afterEach(() => {
      if (originalClipboardDescriptor) {
        Object.defineProperty(
          navigator,
          "clipboard",
          originalClipboardDescriptor,
        );
      } else {
        delete (navigator as unknown as Record<string, unknown>).clipboard;
      }
    });

    it("falls back to readText when read is missing, handles empty DataError without throwing, and rejects cleanly when unsupported", async () => {
      // 1. Missing navigator.clipboard -> throws clear ExcalidrawError (not clipboardItems is not iterable)
      setNavigatorClipboard(undefined);
      await expect(readSystemClipboard()).rejects.toThrow(
        "Clipboard API is not supported",
      );

      // 2. read() absent, readText() available -> returns text/plain cleanly
      setNavigatorClipboard({
        readText: vi.fn().mockResolvedValue("hello from readText"),
      });
      await expect(readSystemClipboard()).resolves.toEqual({
        [MIME_TYPES.text]: "hello from readText",
      });

      // 3. read() throws DataError (empty clipboard) & readText() returns "" -> returns {}
      const dataError = new DOMException(
        "No valid data on clipboard",
        "DataError",
      );
      setNavigatorClipboard({
        read: vi.fn().mockRejectedValue(dataError),
        readText: vi.fn().mockResolvedValue(""),
      });
      await expect(readSystemClipboard()).resolves.toEqual({});

      // 4. read() throws DataError & readText() also throws DataError -> returns {}
      setNavigatorClipboard({
        read: vi.fn().mockRejectedValue(dataError),
        readText: vi.fn().mockRejectedValue(dataError),
      });
      await expect(readSystemClipboard()).resolves.toEqual({});

      // 5. read() throws DataError & readText() unavailable -> returns {}
      setNavigatorClipboard({
        read: vi.fn().mockRejectedValue(dataError),
      });
      await expect(readSystemClipboard()).resolves.toEqual({});

      // 6. Both read() and readText() fail with NotAllowedError -> propagates NotAllowedError
      const notAllowedError = new DOMException("Denied", "NotAllowedError");
      setNavigatorClipboard({
        read: vi.fn().mockRejectedValue(notAllowedError),
        readText: vi.fn().mockRejectedValue(notAllowedError),
      });
      await expect(readSystemClipboard()).rejects.toMatchObject({
        name: "NotAllowedError",
      });

      // 6b. read() rejects with SecurityError + readText() resolves to "" -> rethrows SecurityError
      const securityError = new DOMException("Blocked", "SecurityError");
      setNavigatorClipboard({
        read: vi.fn().mockRejectedValue(securityError),
        readText: vi.fn().mockResolvedValue(""),
      });
      await expect(readSystemClipboard()).rejects.toMatchObject({
        name: "SecurityError",
      });

      // 6c. read() rejects with SecurityError + readText() rejects with DataError -> rethrows SecurityError
      setNavigatorClipboard({
        read: vi.fn().mockRejectedValue(securityError),
        readText: vi.fn().mockRejectedValue(dataError),
      });
      await expect(readSystemClipboard()).rejects.toMatchObject({
        name: "SecurityError",
      });

      // 7. read() returns ClipboardItem with parameterized MIME types -> normalized cleanly
      setNavigatorClipboard({
        read: vi.fn().mockResolvedValue([
          {
            types: ["text/plain;charset=utf-8", "image/svg+xml;charset=utf-8"],
            getType: async (type: string) =>
              type.startsWith("text/plain")
                ? new Blob(["hello"], { type })
                : new Blob(["<svg/>"], { type }),
          },
        ]),
      });
      const result = await readSystemClipboard();
      expect(result[MIME_TYPES.text]).toBe("hello");
      expect(result[MIME_TYPES.svg]).toBeInstanceOf(File);
      expect((result[MIME_TYPES.svg] as File).type).toBe(MIME_TYPES.svg);
    });
  });

  describe("createPasteEvent, clipboardContainsElements & copyBlobToClipboardAsPng", () => {
    it("createPasteEvent does not mutate caller files array and skips undefined type entries", () => {
      const existingFile = new File(["a"], "a.png", { type: MIME_TYPES.png });
      const extraFile = new File(["b"], "b.png", { type: MIME_TYPES.png });
      const callerFiles = [existingFile];

      const event = createPasteEvent({
        types: {
          "text/plain": undefined,
          "text/html": null as unknown as string,
          "image/png": extraFile,
        },
        files: callerFiles,
      });

      expect(callerFiles).toEqual([existingFile]);
      expect(event.clipboardData?.files).toHaveLength(2);
    });

    it("parseClipboard ignores malformed clipboard JSON with non-object/array files field", async () => {
      const rect = API.createElement({ type: "rectangle" });
      const badFilesArrayJson = JSON.stringify({
        type: EXPORT_DATA_TYPES.excalidrawClipboard,
        elements: [rect],
        files: [],
      });
      const badFilesStringJson = JSON.stringify({
        type: EXPORT_DATA_TYPES.excalidrawClipboard,
        elements: [rect],
        files: "bad",
      });

      const parsedArrayFiles = await parseClipboard(
        await parseDataTransferEvent(
          createPasteEvent({ types: { "text/plain": badFilesArrayJson } }),
        ),
      );
      expect(parsedArrayFiles.elements).toBeUndefined();
      expect(parsedArrayFiles.text).toBe(badFilesArrayJson);

      const parsedStringFiles = await parseClipboard(
        await parseDataTransferEvent(
          createPasteEvent({ types: { "text/plain": badFilesStringJson } }),
        ),
      );
      expect(parsedStringFiles.elements).toBeUndefined();
      expect(parsedStringFiles.text).toBe(badFilesStringJson);
    });

    it("copyBlobToClipboardAsPng fails fast when Clipboard API is unavailable", async () => {
      const blobFactory = vi.fn(
        async () => new Blob(["png"], { type: MIME_TYPES.png }),
      );
      await expect(copyBlobToClipboardAsPng(blobFactory())).rejects.toThrow(
        "Clipboard API is not supported",
      );
    });
  });
});
