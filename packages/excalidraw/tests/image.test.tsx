import { MIME_TYPES, randomId, reseed } from "@excalidraw/common";
import * as imageElementModule from "@excalidraw/element/image";

import type { ExcalidrawImageElement, FileId } from "@excalidraw/element/types";

import * as blobModule from "../data/blob";
import * as filesystemModule from "../data/filesystem";
import { Excalidraw } from "../index";
import { createPasteEvent } from "../clipboard";

import { API } from "./helpers/api";
import { mockMultipleHTMLImageElements } from "./helpers/mocks";
import { UI } from "./helpers/ui";
import { GlobalTestState, act, render, waitFor } from "./test-utils";
import {
  DEER_IMAGE_DIMENSIONS,
  SMILEY_IMAGE_DIMENSIONS,
} from "./fixtures/constants";
import { INITIALIZED_IMAGE_PROPS } from "./helpers/constants";

import type { DataURL, ExcalidrawProps } from "../types";

const { h } = window;

export const setupImageTest = async (
  sizes: { width: number; height: number }[],
  props?: ExcalidrawProps,
) => {
  await render(
    <Excalidraw autoFocus={true} handleKeyboardGlobally={true} {...props} />,
  );

  h.state.height = 1000;

  mockMultipleHTMLImageElements(sizes.map((size) => [size.width, size.height]));
};

describe("resizeImageFile", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns the original file when it already fits the max dimensions", async () => {
    mockMultipleHTMLImageElements([[100, 100]]);

    const imageFile = new File([new Uint8Array([1, 2, 3])], "image.png", {
      type: MIME_TYPES.png,
    });

    await expect(
      blobModule.resizeImageFile(imageFile, { maxWidthOrHeight: 200 }),
    ).resolves.toBe(imageFile);
  });
});

describe("image insertion", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();

    reseed(7);

    const generateIdSpy = vi.spyOn(blobModule, "generateIdFromFile");
    const resizeFileSpy = vi.spyOn(blobModule, "resizeImageFile");

    generateIdSpy.mockImplementation(() =>
      Promise.resolve(randomId() as FileId),
    );
    resizeFileSpy.mockImplementation((file: File) => Promise.resolve(file));

    Object.assign(document, {
      elementFromPoint: () => GlobalTestState.canvas,
    });
  });

  const setup = () =>
    setupImageTest([DEER_IMAGE_DIMENSIONS, SMILEY_IMAGE_DIMENSIONS]);

  const assert = async () => {
    await waitFor(() => {
      expect(h.elements).toEqual([
        expect.objectContaining({
          ...INITIALIZED_IMAGE_PROPS,
          ...DEER_IMAGE_DIMENSIONS,
        }),
        expect.objectContaining({
          ...INITIALIZED_IMAGE_PROPS,
          ...SMILEY_IMAGE_DIMENSIONS,
        }),
      ]);
    });
    // Not placed on top of each other
    const dimensionsSet = new Set(h.elements.map((el) => `${el.x}-${el.y}`));
    expect(dimensionsSet.size).toEqual(h.elements.length);
  };

  it("should eventually initialize all dropped images", async () => {
    await setup();

    const files = await Promise.all([
      API.loadFile("./fixtures/deer.png"),
      API.loadFile("./fixtures/smiley.png"),
    ]);
    await API.drop(files.map((file) => ({ kind: "file", file })));

    await assert();
  });

  it("should eventually initialize all pasted images", async () => {
    await setup();

    document.dispatchEvent(
      createPasteEvent({
        files: await Promise.all([
          API.loadFile("./fixtures/deer.png"),
          API.loadFile("./fixtures/smiley.png"),
        ]),
      }),
    );

    await assert();
  });

  it("should eventually initialize all images added through image tool", async () => {
    await setup();

    const fileOpenSpy = vi.spyOn(filesystemModule, "fileOpen");
    fileOpenSpy.mockImplementation(
      async () =>
        await Promise.all([
          API.loadFile("./fixtures/deer.png"),
          API.loadFile("./fixtures/smiley.png"),
        ]),
    );
    UI.clickExtraTool("image");

    await assert();
  });

  it("passes host-configured max image dimensions to the resize helper", async () => {
    await setupImageTest([DEER_IMAGE_DIMENSIONS], {
      imageOptions: { maxWidthOrHeight: 2048 },
    });

    await API.drop([
      { kind: "file", file: await API.loadFile("./fixtures/deer.png") },
    ]);

    await waitFor(() => {
      expect(blobModule.resizeImageFile).toHaveBeenCalledWith(
        expect.any(File),
        { maxWidthOrHeight: 2048 },
      );
    });
  });

  it("enforces host-configured max image file size", async () => {
    await setupImageTest([DEER_IMAGE_DIMENSIONS], {
      imageOptions: { maxFileSizeBytes: 1024 * 1024 },
    });

    await API.drop([
      {
        kind: "file",
        file: new File([new Uint8Array(2 * 1024 * 1024)], "image.png", {
          type: MIME_TYPES.png,
        }),
      },
    ]);

    await waitFor(() => {
      expect(h.state.errorMessage).toBe(
        "File is too big. Maximum allowed size is 1MB.",
      );
    });
  });

  it("stops retrying corrupt images after transitioning once to status error and recovers when addFiles supplies a valid dataURL (#112)", async () => {
    const onChange = vi.fn();
    await render(<Excalidraw onChange={onChange} />);

    const fileId = "img112-corrupt" as FileId;
    const badDataURL = "data:image/png;base64,CORRUPT" as DataURL;
    const goodDataURL = "data:image/png;base64,VALID" as DataURL;

    const originalCreateImage = h.app.renderEnvironment.createImage.bind(
      h.app.renderEnvironment,
    );
    let corruptDecodeAttempts = 0;
    const createImageSpy = vi
      .spyOn(h.app.renderEnvironment, "createImage")
      .mockImplementation(() => {
        const img = originalCreateImage();
        let currentSrc = "";
        Object.defineProperty(img, "src", {
          configurable: true,
          get: () => currentSrc,
          set: (val: string) => {
            currentSrc = val;
            if (val === badDataURL) {
              corruptDecodeAttempts++;
              queueMicrotask(() => {
                img.onerror?.(new Event("error"));
              });
            } else if (val === goodDataURL) {
              queueMicrotask(() => {
                img.onload?.(new Event("load"));
              });
            }
          },
        });
        return img;
      });

    const updateCacheSpy = vi.spyOn(imageElementModule, "updateImageCache");

    try {
      const imageEl = API.createElement({
        type: "image",
        id: "img112-el",
        fileId,
        status: "saved",
      });

      act(() => {
        h.app.addFiles([
          {
            id: fileId,
            mimeType: MIME_TYPES.png,
            dataURL: badDataURL,
            created: 1,
          },
        ]);
        API.setElements([imageEl]);
      });

      // First decode fails -> element transitions to status "error" and imageCache is clean
      await waitFor(() => {
        const el = h.elements[0] as ExcalidrawImageElement;
        expect(el.status).toBe("error");
      });
      expect(h.app.imageCache.has(fileId)).toBe(false);
      expect(corruptDecodeAttempts).toBeGreaterThanOrEqual(1);

      const attemptsAfterFirstFailure = corruptDecodeAttempts;
      const versionAfterFirstFailure = h.elements[0].version;
      const onChangeCountAfterFailure = onChange.mock.calls.length;
      updateCacheSpy.mockClear();

      // Triggering subsequent cache refreshes (like scheduleImageRefresh every 500ms)
      // must NOT retry decoding or churn replaceAllElements / onChange!
      await act(async () => {
        await (
          h.app as unknown as {
            addNewImagesToImageCache: () => Promise<void>;
          }
        ).addNewImagesToImageCache();
        await (
          h.app as unknown as {
            addNewImagesToImageCache: () => Promise<void>;
          }
        ).addNewImagesToImageCache();
      });

      expect(corruptDecodeAttempts).toBe(attemptsAfterFirstFailure);
      expect(updateCacheSpy).not.toHaveBeenCalled();
      expect(h.elements[0].version).toBe(versionAfterFirstFailure);
      expect(onChange.mock.calls.length).toBe(onChangeCountAfterFailure);

      // Supplying a new valid dataURL via addFiles must recover automatically!
      act(() => {
        h.app.addFiles([
          {
            id: fileId,
            mimeType: MIME_TYPES.png,
            dataURL: goodDataURL,
            created: 2,
          },
        ]);
      });

      await waitFor(() => {
        const entry = h.app.imageCache.get(fileId);
        expect(entry).toBeDefined();
        expect(entry!.image instanceof Promise).toBe(false);
        expect((h.elements[0] as ExcalidrawImageElement).status).toBe("saved");
      });

      // Also verify MIME_TYPES.binary transitions once to error, does not retry,
      // and recovers when addFiles supplies a valid image mimeType
      const binaryFileId = "img112-binary" as FileId;
      const binaryEl = API.createElement({
        type: "image",
        id: "img112-binary-el",
        fileId: binaryFileId,
        status: "saved",
      });

      act(() => {
        h.app.addFiles([
          {
            id: binaryFileId,
            mimeType: MIME_TYPES.binary,
            dataURL: goodDataURL,
            created: 3,
          },
        ]);
        API.setElements([h.elements[0], binaryEl]);
      });

      await waitFor(() => {
        const el = h.elements[1] as ExcalidrawImageElement;
        expect(el.status).toBe("error");
      });
      const binaryVersionAfterFailure = h.elements[1].version;
      updateCacheSpy.mockClear();

      await act(async () => {
        await (
          h.app as unknown as {
            addNewImagesToImageCache: () => Promise<void>;
          }
        ).addNewImagesToImageCache();
      });

      expect(updateCacheSpy).not.toHaveBeenCalled();
      expect(h.elements[1].version).toBe(binaryVersionAfterFailure);

      act(() => {
        h.app.addFiles([
          {
            id: binaryFileId,
            mimeType: MIME_TYPES.png,
            dataURL: goodDataURL,
            created: 4,
          },
        ]);
      });

      await waitFor(() => {
        const entry = h.app.imageCache.get(binaryFileId);
        expect(entry).toBeDefined();
        expect(entry!.image instanceof Promise).toBe(false);
        expect((h.elements[1] as ExcalidrawImageElement).status).toBe("saved");
      });
    } finally {
      updateCacheSpy.mockRestore();
      createImageSpy.mockRestore();
    }
  });
});
