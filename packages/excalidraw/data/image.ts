import tEXt from "png-chunk-text";
import encodePng from "png-chunks-encode";
import decodePng from "png-chunks-extract";

import { EXPORT_DATA_TYPES, MIME_TYPES } from "@excalidraw/common";

import { blobToArrayBuffer } from "./blob";
import { encode, decode } from "./encode";

// -----------------------------------------------------------------------------
// PNG
// -----------------------------------------------------------------------------

const tryDecodeTEXtChunk = (chunk: {
  name: string;
  data: Uint8Array;
}): { keyword: string; text: string } | null => {
  if (chunk.name !== "tEXt") {
    return null;
  }
  try {
    return tEXt.decode(chunk.data);
  } catch {
    return null;
  }
};

export const getTEXtChunk = async (
  blob: Blob,
): Promise<{ keyword: string; text: string } | null> => {
  const chunks = decodePng(new Uint8Array(await blobToArrayBuffer(blob)));
  let excalidrawChunk: { keyword: string; text: string } | null = null;
  let firstTextChunk: { keyword: string; text: string } | null = null;
  for (const chunk of chunks) {
    const decoded = tryDecodeTEXtChunk(chunk);
    if (!decoded) {
      continue;
    }
    if (!firstTextChunk) {
      firstTextChunk = decoded;
    }
    if (decoded.keyword === MIME_TYPES.excalidraw) {
      excalidrawChunk = decoded;
    }
  }
  return excalidrawChunk ?? firstTextChunk;
};

export const encodePngMetadata = async ({
  blob,
  metadata,
}: {
  blob: Blob;
  metadata: string;
}) => {
  const chunks = decodePng(
    new Uint8Array(await blobToArrayBuffer(blob)),
  ).filter(
    (chunk) => tryDecodeTEXtChunk(chunk)?.keyword !== MIME_TYPES.excalidraw,
  );

  const metadataChunk = tEXt.encode(
    MIME_TYPES.excalidraw,
    JSON.stringify(
      encode({
        text: metadata,
        compress: true,
      }),
    ),
  );
  // insert metadata before IEND chunk
  const iendIndex = chunks.findIndex(
    (chunk) => (chunk.name as string) === "IEND",
  );
  if (iendIndex === -1) {
    chunks.push(metadataChunk);
  } else {
    chunks.splice(iendIndex, 0, metadataChunk);
  }

  return new Blob([encodePng(chunks)], { type: MIME_TYPES.png });
};

export const decodePngMetadata = async (blob: Blob) => {
  const metadata = await getTEXtChunk(blob);
  if (metadata?.keyword === MIME_TYPES.excalidraw) {
    let encodedData: unknown;
    try {
      encodedData = JSON.parse(metadata.text);
    } catch (error) {
      console.error(error);
      throw new Error("FAILED");
    }

    if (
      !encodedData ||
      typeof encodedData !== "object" ||
      Array.isArray(encodedData)
    ) {
      throw new Error("INVALID");
    }

    try {
      if (!("encoded" in encodedData)) {
        // legacy, un-encoded scene JSON
        if (
          "type" in encodedData &&
          encodedData.type === EXPORT_DATA_TYPES.excalidraw
        ) {
          return metadata.text;
        }
        throw new Error("FAILED");
      }
      return decode(encodedData as Parameters<typeof decode>[0]);
    } catch (error) {
      console.error(error);
      throw new Error("FAILED");
    }
  }
  throw new Error("INVALID");
};
