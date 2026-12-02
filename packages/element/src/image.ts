// -----------------------------------------------------------------------------
// ExcalidrawImageElement & related helpers
// -----------------------------------------------------------------------------

import { MIME_TYPES, SVG_NS } from "@excalidraw/common";

import type {
  AppClassProperties,
  DataURL,
  BinaryFiles,
} from "@excalidraw/excalidraw/types";

import { getRenderEnvironment } from "./renderEnvironment";
import { isInitializedImageElement } from "./typeChecks";

import type {
  ExcalidrawElement,
  FileId,
  InitializedExcalidrawImageElement,
} from "./types";

export const loadHTMLImageElement = (
  dataURL: DataURL,
  createImage: () => HTMLImageElement = () =>
    getRenderEnvironment().createImage(),
) => {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = createImage();
    image.onload = () => {
      image.onload = null;
      image.onerror = null;
      resolve(image);
    };
    image.onerror = (error) => {
      image.onload = null;
      image.onerror = null;
      reject(error);
    };
    image.src = dataURL;
  });
};

/** NOTE: updates cache even if already populated with given image. Thus,
 * you should filter out the images upstream if you want to optimize this. */
export const updateImageCache = async ({
  fileIds,
  files,
  imageCache,
  createImage,
}: {
  fileIds: FileId[];
  files: BinaryFiles;
  imageCache: AppClassProperties["imageCache"];
  /** creates images in the owner window so cross-document scenes keep
   * runtime ownership of their HTMLImageElements */
  createImage?: () => HTMLImageElement;
}) => {
  const processedFileIds = new Set<FileId>();
  const updatedFiles = new Map<FileId, true>();
  const erroredFiles = new Map<FileId, true>();

  await Promise.all(
    fileIds.reduce((promises, fileId) => {
      const fileData = Object.prototype.hasOwnProperty.call(files, fileId)
        ? files[fileId as string]
        : undefined;
      if (fileData && !processedFileIds.has(fileId)) {
        processedFileIds.add(fileId);
        return promises.concat(
          (async () => {
            let data:
              | {
                  readonly image: Promise<HTMLImageElement>;
                  readonly mimeType: Exclude<
                    typeof fileData.mimeType,
                    typeof MIME_TYPES.binary
                  >;
                }
              | undefined;
            try {
              if (fileData.mimeType === MIME_TYPES.binary) {
                throw new Error("Only images can be added to ImageCache");
              }

              const imagePromise = loadHTMLImageElement(
                fileData.dataURL,
                createImage,
              );
              data = {
                image: imagePromise,
                mimeType: fileData.mimeType,
              } as const;
              // store the promise immediately to indicate there's an in-progress
              // initialization
              imageCache.set(fileId, data);

              const image = await imagePromise;

              if (imageCache.get(fileId) === data) {
                imageCache.set(fileId, { ...data, image });
                updatedFiles.set(fileId, true);
              }
            } catch {
              if (!data) {
                erroredFiles.set(fileId, true);
              } else if (imageCache.get(fileId) === data) {
                imageCache.delete(fileId);
                erroredFiles.set(fileId, true);
              }
            }
          })(),
        );
      }
      return promises;
    }, [] as Promise<void>[]),
  );

  return {
    imageCache,
    /** files whose imageCache entry was updated with a decoded HTMLImageElement */
    updatedFiles,
    /** files that failed when creating HTMLImageElement */
    erroredFiles,
  };
};

export const getInitializedImageElements = (
  elements: readonly ExcalidrawElement[],
) =>
  elements.filter((element) =>
    isInitializedImageElement(element),
  ) as InitializedExcalidrawImageElement[];

export const isHTMLSVGElement = (node: Node | null): node is SVGElement => {
  // lower-casing due to XML/HTML convention differences
  // https://johnresig.com/blog/nodename-case-sensitivity
  return node?.nodeName.toLowerCase() === "svg";
};

const DEFAULT_SVG_DIMENSION = 50;
const SVG_NUMBER_SOURCE = "[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?";
const SVG_VIEWBOX_RE = new RegExp(
  `^\\s*(${SVG_NUMBER_SOURCE})(?:\\s*,\\s*|\\s+)(${SVG_NUMBER_SOURCE})(?:\\s*,\\s*|\\s+)(${SVG_NUMBER_SOURCE})(?:\\s*,\\s*|\\s+)(${SVG_NUMBER_SOURCE})\\s*$`,
);
const SVG_LENGTH_RE = new RegExp(`^(${SVG_NUMBER_SOURCE})([a-z]+)?$`, "i");

const SVG_ABSOLUTE_UNIT_TO_PX: Record<string, number> = {
  "": 1,
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / (2.54 * 40),
};

const SVG_RELATIVE_UNITS = new Set([
  "em",
  "ex",
  "rem",
  "ch",
  "vw",
  "vh",
  "vmin",
  "vmax",
]);

type ParsedSVGLength = {
  raw: string;
  value: number;
  unit: string;
  pxValue: number | null;
};

const parseSVGViewBox = (
  viewBox: string | null,
): { minX: number; minY: number; width: number; height: number } | null => {
  if (!viewBox) {
    return null;
  }
  const match = viewBox.match(SVG_VIEWBOX_RE);
  if (!match) {
    return null;
  }
  const minX = Number(match[1]);
  const minY = Number(match[2]);
  const width = Number(match[3]);
  const height = Number(match[4]);
  if (
    !Number.isFinite(minX) ||
    !Number.isFinite(minY) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }
  return { minX, minY, width, height };
};

const parseSVGLength = (raw: string | null): ParsedSVGLength | null => {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === "auto" || trimmed.includes("%")) {
    return null;
  }
  const match = trimmed.match(SVG_LENGTH_RE);
  if (!match) {
    return null;
  }
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) {
    return null;
  }
  const unit = (match[2] ?? "").toLowerCase();
  if (Object.prototype.hasOwnProperty.call(SVG_ABSOLUTE_UNIT_TO_PX, unit)) {
    const pxValue = value * SVG_ABSOLUTE_UNIT_TO_PX[unit];
    if (!Number.isFinite(pxValue) || pxValue <= 0) {
      return null;
    }
    return {
      raw: trimmed,
      value,
      unit,
      pxValue,
    };
  }
  if (SVG_RELATIVE_UNITS.has(unit)) {
    return {
      raw: trimmed,
      value,
      unit,
      pxValue: null,
    };
  }
  return null;
};

export const normalizeSVG = (SVGString: string) => {
  const doc = new DOMParser().parseFromString(SVGString, MIME_TYPES.svg);
  const errorNode = doc.querySelector("parsererror");
  const svg = doc.documentElement;
  if (errorNode || !svg || svg.tagName !== "svg") {
    throw new Error("Invalid SVG");
  }

  const rawXmlns = svg.getAttribute("xmlns");
  const trimmedXmlns = rawXmlns?.trim();
  if (trimmedXmlns && rawXmlns !== SVG_NS) {
    throw new Error("Invalid SVG");
  }
  const hasXmlns = rawXmlns === SVG_NS;
  if (svg.hasAttribute("xmlns") && !hasXmlns) {
    svg.removeAttribute("xmlns");
  }

  const parsedWidth = parseSVGLength(svg.getAttribute("width"));
  const parsedHeight = parseSVGLength(svg.getAttribute("height"));
  const parsedViewBox = parseSVGViewBox(svg.getAttribute("viewBox"));

  let viewBoxWidth: number;
  let viewBoxHeight: number;

  if (parsedWidth && parsedHeight) {
    viewBoxWidth = parsedWidth.pxValue ?? parsedWidth.value;
    viewBoxHeight = parsedHeight.pxValue ?? parsedHeight.value;
  } else if (parsedWidth) {
    if (parsedViewBox) {
      const computedHeight =
        (parsedWidth.value * parsedViewBox.height) / parsedViewBox.width;
      if (Number.isFinite(computedHeight) && computedHeight > 0) {
        svg.setAttribute("height", `${computedHeight}${parsedWidth.unit}`);
      } else {
        svg.setAttribute("width", `${parsedViewBox.width}`);
        svg.setAttribute("height", `${parsedViewBox.height}`);
      }
      viewBoxWidth = parsedViewBox.width;
      viewBoxHeight = parsedViewBox.height;
    } else {
      svg.setAttribute("height", `${DEFAULT_SVG_DIMENSION}`);
      viewBoxWidth = parsedWidth.pxValue ?? parsedWidth.value;
      viewBoxHeight = DEFAULT_SVG_DIMENSION;
    }
  } else if (parsedHeight) {
    if (parsedViewBox) {
      const computedWidth =
        (parsedHeight.value * parsedViewBox.width) / parsedViewBox.height;
      if (Number.isFinite(computedWidth) && computedWidth > 0) {
        svg.setAttribute("width", `${computedWidth}${parsedHeight.unit}`);
      } else {
        svg.setAttribute("width", `${parsedViewBox.width}`);
        svg.setAttribute("height", `${parsedViewBox.height}`);
      }
      viewBoxWidth = parsedViewBox.width;
      viewBoxHeight = parsedViewBox.height;
    } else {
      svg.setAttribute("width", `${DEFAULT_SVG_DIMENSION}`);
      viewBoxWidth = DEFAULT_SVG_DIMENSION;
      viewBoxHeight = parsedHeight.pxValue ?? parsedHeight.value;
    }
  } else if (parsedViewBox) {
    svg.setAttribute("width", `${parsedViewBox.width}`);
    svg.setAttribute("height", `${parsedViewBox.height}`);
    viewBoxWidth = parsedViewBox.width;
    viewBoxHeight = parsedViewBox.height;
  } else {
    svg.setAttribute("width", `${DEFAULT_SVG_DIMENSION}`);
    svg.setAttribute("height", `${DEFAULT_SVG_DIMENSION}`);
    viewBoxWidth = DEFAULT_SVG_DIMENSION;
    viewBoxHeight = DEFAULT_SVG_DIMENSION;
  }

  // Make sure viewBox is set to valid unitless numeric dimensions
  if (!parsedViewBox) {
    svg.setAttribute("viewBox", `0 0 ${viewBoxWidth} ${viewBoxHeight}`);
  }

  const serialized = svg.outerHTML;
  if (!hasXmlns) {
    return serialized.replace(/^<svg(?=[\s/>])/, `<svg xmlns="${SVG_NS}"`);
  }

  return serialized;
};
