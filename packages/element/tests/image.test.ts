import { MIME_TYPES } from "@excalidraw/common";
import { vi } from "vitest";

import type {
  AppClassProperties,
  BinaryFiles,
  DataURL,
} from "@excalidraw/excalidraw/types";

import {
  loadHTMLImageElement,
  normalizeSVG,
  updateImageCache,
} from "../src/image";

import type { FileId } from "../src/types";

const createMockImage = () => {
  const img = {
    onload: null as (() => void) | null,
    onerror: null as ((err: unknown) => void) | null,
    _src: "",
    get src() {
      return this._src;
    },
    set src(val: string) {
      this._src = val;
    },
  };
  return img as unknown as HTMLImageElement;
};

describe("loadHTMLImageElement, updateImageCache & normalizeSVG hardening (#112)", () => {
  describe("loadHTMLImageElement", () => {
    it("detaches onload and onerror handlers on both resolve and reject", async () => {
      const okImg = createMockImage();
      const okPromise = loadHTMLImageElement(
        "data:image/png;base64,ok" as DataURL,
        () => okImg,
      );
      expect(okImg.onload).not.toBeNull();
      expect(okImg.onerror).not.toBeNull();
      okImg.onload!(new Event("load"));
      await expect(okPromise).resolves.toBe(okImg);
      expect(okImg.onload).toBeNull();
      expect(okImg.onerror).toBeNull();

      const badImg = createMockImage();
      const badPromise = loadHTMLImageElement(
        "data:image/png;base64,bad" as DataURL,
        () => badImg,
      );
      expect(badImg.onload).not.toBeNull();
      expect(badImg.onerror).not.toBeNull();
      badImg.onerror!(new Event("error"));
      await expect(badPromise).rejects.toBeInstanceOf(Event);
      expect(badImg.onload).toBeNull();
      expect(badImg.onerror).toBeNull();
    });
  });

  describe("updateImageCache", () => {
    it("evicts failed decode promise from imageCache so retries succeed instead of staying poisoned", async () => {
      const fileId = "file-112-retry" as FileId;
      const imageCache: AppClassProperties["imageCache"] = new Map();
      const files: BinaryFiles = {
        [fileId]: {
          id: fileId,
          mimeType: MIME_TYPES.png,
          dataURL: "data:image/png;base64,img" as DataURL,
          created: 1,
        },
      };

      // First attempt fails to decode
      const badImg = createMockImage();
      const firstAttempt = updateImageCache({
        fileIds: [fileId],
        files,
        imageCache,
        createImage: () => badImg,
      });
      badImg.onerror!(new Event("error"));
      const firstResult = await firstAttempt;

      expect(firstResult.erroredFiles.has(fileId)).toBe(true);
      // Must NOT leave rejected promise poisoned in imageCache
      expect(imageCache.has(fileId)).toBe(false);
      expect(firstResult.updatedFiles.has(fileId)).toBe(false);

      // Subsequent retry succeeds cleanly
      const goodImg = createMockImage();
      const secondAttempt = updateImageCache({
        fileIds: [fileId],
        files,
        imageCache,
        createImage: () => goodImg,
      });
      goodImg.onload!(new Event("load"));
      const secondResult = await secondAttempt;

      expect(secondResult.erroredFiles.size).toBe(0);
      expect(secondResult.updatedFiles.has(fileId)).toBe(true);
      expect(imageCache.get(fileId)?.image).toBe(goodImg);
    });

    it("guards against stale async resolve or reject overwriting a newer load for the same fileId", async () => {
      const fileId = "file-112-race" as FileId;
      const imageCache: AppClassProperties["imageCache"] = new Map();
      const filesV1: BinaryFiles = {
        [fileId]: {
          id: fileId,
          mimeType: MIME_TYPES.png,
          dataURL: "data:image/png;base64,v1" as DataURL,
          created: 1,
        },
      };
      const filesV2: BinaryFiles = {
        [fileId]: {
          id: fileId,
          mimeType: MIME_TYPES.png,
          dataURL: "data:image/png;base64,v2" as DataURL,
          created: 2,
        },
      };

      // Case 1: Load 1 resolves AFTER Load 2 resolves -> must NOT clobber img2 with stale img1
      const img1 = createMockImage();
      const img2 = createMockImage();
      const load1 = updateImageCache({
        fileIds: [fileId],
        files: filesV1,
        imageCache,
        createImage: () => img1,
      });
      const load2 = updateImageCache({
        fileIds: [fileId],
        files: filesV2,
        imageCache,
        createImage: () => img2,
      });

      img2.onload!(new Event("load"));
      await load2;
      expect(imageCache.get(fileId)?.image).toBe(img2);

      img1.onload!(new Event("load"));
      const load1Result = await load1;
      expect(imageCache.get(fileId)?.image).toBe(img2);
      expect(load1Result.updatedFiles.has(fileId)).toBe(false);

      // Case 2: Load 3 starts, Load 4 supersedes it and resolves, then Load 3 rejects -> must NOT delete img4
      const img3 = createMockImage();
      const img4 = createMockImage();
      const load3 = updateImageCache({
        fileIds: [fileId],
        files: filesV1,
        imageCache,
        createImage: () => img3,
      });
      const load4 = updateImageCache({
        fileIds: [fileId],
        files: filesV2,
        imageCache,
        createImage: () => img4,
      });

      img4.onload!(new Event("load"));
      await load4;
      expect(imageCache.get(fileId)?.image).toBe(img4);

      img3.onerror!(new Event("error"));
      const load3Result = await load3;
      expect(imageCache.get(fileId)?.image).toBe(img4);
      expect(load3Result.erroredFiles.has(fileId)).toBe(false);

      // Case 3: binary mimeType throws before touching existing valid cache entry
      const binaryFiles: BinaryFiles = {
        [fileId]: {
          id: fileId,
          mimeType: MIME_TYPES.binary,
          dataURL: "data:application/octet-stream;base64,AA==" as DataURL,
          created: 3,
        },
      };
      const binaryResult = await updateImageCache({
        fileIds: [fileId],
        files: binaryFiles,
        imageCache,
        createImage: vi.fn(),
      });
      expect(binaryResult.erroredFiles.has(fileId)).toBe(true);
      expect(imageCache.get(fileId)?.image).toBe(img4);

      // Case 4: prototype keys like "toString" must not be treated as present files
      const protoCreateImage = vi.fn();
      const protoResult = await updateImageCache({
        fileIds: ["toString" as FileId],
        files: {},
        imageCache,
        createImage: protoCreateImage,
      });
      expect(protoCreateImage).not.toHaveBeenCalled();
      expect(protoResult.updatedFiles.size).toBe(0);
      expect(protoResult.erroredFiles.size).toBe(0);
    });
  });

  describe("normalizeSVG", () => {
    const parseRootSvg = (svgString: string) =>
      new DOMParser().parseFromString(svgString, MIME_TYPES.svg)
        .documentElement;

    it("rejects non-SVG root XML even when containing a nested <svg>", () => {
      expect(() =>
        normalizeSVG(
          '<wrapper><svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg></wrapper>',
        ),
      ).toThrow("Invalid SVG");
      expect(() => normalizeSVG("not xml at all")).toThrow("Invalid SVG");
    });

    it("parses comma-separated, negative, decimal, leading-dot, and scientific viewBox values and adds xmlns safely", () => {
      const commaSvg = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox=" 0 , 0 , 200 , 100 "></svg>',
        ),
      );
      expect(commaSvg.getAttribute("width")).toBe("200");
      expect(commaSvg.getAttribute("height")).toBe("100");

      const negDecimalSvg = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -20 200.5 100.25"></svg>',
        ),
      );
      expect(negDecimalSvg.getAttribute("width")).toBe("200.5");
      expect(negDecimalSvg.getAttribute("height")).toBe("100.25");

      const leadingDotSvg = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 .5 .25"></svg>',
        ),
      );
      expect(leadingDotSvg.getAttribute("width")).toBe("0.5");
      expect(leadingDotSvg.getAttribute("height")).toBe("0.25");

      const sciSvg = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-5.5, -2.5, 1e2, 5e1"></svg>',
        ),
      );
      expect(sciSvg.getAttribute("width")).toBe("100");
      expect(sciSvg.getAttribute("height")).toBe("50");

      // Invalid zero/negative viewBox dimensions fall back to 50x50 and replace bad viewBox
      const zeroVbSvg = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 0 100"></svg>',
        ),
      );
      expect(zeroVbSvg.getAttribute("width")).toBe("50");
      expect(zeroVbSvg.getAttribute("height")).toBe("50");
      expect(zeroVbSvg.getAttribute("viewBox")).toBe("0 0 50 50");

      // Missing xmlns attribute is added cleanly without corrupting child namespaces
      const noXmlnsSvg = parseRootSvg(
        normalizeSVG(
          '<svg viewBox="0 0 80 40"><rect width="80" height="40"/></svg>',
        ),
      );
      expect(noXmlnsSvg.getAttribute("xmlns")).toBe(
        "http://www.w3.org/2000/svg",
      );
      expect(noXmlnsSvg.namespaceURI).toBe("http://www.w3.org/2000/svg");
      expect(noXmlnsSvg.querySelector("rect")?.namespaceURI).toBe(
        "http://www.w3.org/2000/svg",
      );
      expect(noXmlnsSvg.getAttribute("width")).toBe("80");
      expect(noXmlnsSvg.getAttribute("height")).toBe("40");
    });

    it("preserves explicit single width or height and computes proportional counterpart from viewBox", () => {
      const widthOnly = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" width="200" viewBox="0 0 100 50"></svg>',
        ),
      );
      expect(widthOnly.getAttribute("width")).toBe("200");
      expect(widthOnly.getAttribute("height")).toBe("100");

      const widthPxOnly = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" width="200px" height="AUTO" viewBox="0,0,100,50"></svg>',
        ),
      );
      expect(widthPxOnly.getAttribute("width")).toBe("200px");
      expect(widthPxOnly.getAttribute("height")).toBe("100px");

      const heightOnly = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100" viewBox="-10 -10 200 50"></svg>',
        ),
      );
      expect(heightOnly.getAttribute("width")).toBe("400");
      expect(heightOnly.getAttribute("height")).toBe("100");
    });

    it("synthesizes valid unitless numeric viewBox when missing or invalid on px/CSS-unit SVGs", () => {
      const pxSvg = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" width="100px" height="50px"></svg>',
        ),
      );
      expect(pxSvg.getAttribute("width")).toBe("100px");
      expect(pxSvg.getAttribute("height")).toBe("50px");
      expect(pxSvg.getAttribute("viewBox")).toBe("0 0 100 50");

      const inSvg = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" width="2in" height="1in"></svg>',
        ),
      );
      expect(inSvg.getAttribute("viewBox")).toBe("0 0 192 96");

      const whitespaceVbSvg = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" width="120px" height="60px" viewBox="   "></svg>',
        ),
      );
      expect(whitespaceVbSvg.getAttribute("viewBox")).toBe("0 0 120 60");

      const relativeUnitSvg = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" width="10em" height="5em"></svg>',
        ),
      );
      expect(relativeUnitSvg.getAttribute("viewBox")).toBe("0 0 10 5");
    });

    it("enforces exact lowercase <svg> root, validates/repairs xmlns, rejects bogus/spaced lengths, and guards overflow", () => {
      // Exact lowercase <svg> root and valid SVG xmlns required
      expect(() => normalizeSVG('<SVG viewBox="0 0 100 50"></SVG>')).toThrow(
        "Invalid SVG",
      );
      expect(() =>
        normalizeSVG('<svg xmlns="http://example.com/other"></svg>'),
      ).toThrow("Invalid SVG");

      // Empty xmlns="" is repaired to SVG_NS cleanly without corrupting child namespaces
      const emptyXmlnsSvg = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="" viewBox="0 0 100 50"><rect width="100" height="50"/></svg>',
        ),
      );
      expect(emptyXmlnsSvg.getAttribute("xmlns")).toBe(
        "http://www.w3.org/2000/svg",
      );
      expect(emptyXmlnsSvg.namespaceURI).toBe("http://www.w3.org/2000/svg");
      expect(emptyXmlnsSvg.querySelector("rect")?.namespaceURI).toBe(
        "http://www.w3.org/2000/svg",
      );
      expect(emptyXmlnsSvg.getAttribute("width")).toBe("100");
      expect(emptyXmlnsSvg.getAttribute("height")).toBe("50");

      // Spaced unit ("200 px") and unknown/prototype units ("100banana", "100constructor")
      // are rejected and fall back to viewBox
      const spacedUnitSvg = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" width="200 px" height="100banana" viewBox="0 0 80 40"></svg>',
        ),
      );
      expect(spacedUnitSvg.getAttribute("width")).toBe("80");
      expect(spacedUnitSvg.getAttribute("height")).toBe("40");

      const protoUnitSvg = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" width="100constructor" height="50valueOf" viewBox="0 0 60 30"></svg>',
        ),
      );
      expect(protoUnitSvg.getAttribute("width")).toBe("60");
      expect(protoUnitSvg.getAttribute("height")).toBe("30");

      // Overflowing unit conversion ("1e308in") and overflowing proportional scaling never emit "Infinity"
      const overflowUnitSvg = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" width="1e308in" height="50px" viewBox="0 0 20 10"></svg>',
        ),
      );
      expect(overflowUnitSvg.getAttribute("width")).toBe("100px");
      expect(overflowUnitSvg.getAttribute("height")).toBe("50px");
      expect(overflowUnitSvg.outerHTML).not.toContain("Infinity");

      const overflowScaleSvg = parseRootSvg(
        normalizeSVG(
          '<svg xmlns="http://www.w3.org/2000/svg" width="1e308" viewBox="0 0 1 100"></svg>',
        ),
      );
      expect(overflowScaleSvg.getAttribute("width")).toBe("1");
      expect(overflowScaleSvg.getAttribute("height")).toBe("100");
      expect(overflowScaleSvg.outerHTML).not.toContain("Infinity");
    });
  });
});
