import {
  compressData,
  decompressData,
} from "@excalidraw/excalidraw/data/encode";
import {
  decryptData,
  generateEncryptionKey,
  IV_LENGTH_BYTES,
} from "@excalidraw/excalidraw/data/encryption";
import { serializeAsJSON } from "@excalidraw/excalidraw/data/json";
import { isInvisiblySmallElement } from "@excalidraw/element";
import { isInitializedImageElement } from "@excalidraw/element";
import { t } from "@excalidraw/excalidraw/i18n";
import { bytesToHexString } from "@excalidraw/common";

import type { UserIdleState } from "@excalidraw/common";
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";
import type { SceneBounds } from "@excalidraw/element";
import type {
  ExcalidrawElement,
  FileId,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";
import type {
  AppState,
  BinaryFileData,
  BinaryFiles,
  SocketId,
} from "@excalidraw/excalidraw/types";
import type { MakeBrand } from "@excalidraw/common/utility-types";

import {
  DELETED_ELEMENT_TIMEOUT,
  FILE_UPLOAD_MAX_BYTES,
  ROOM_ID_BYTES,
} from "../app_constants";

import { encodeFilesForUpload } from "./FileManager";
import { saveFilesToFirebase } from "./firebase";

import type { WS_SUBTYPES } from "../app_constants";

export type SyncableExcalidrawElement = OrderedExcalidrawElement &
  MakeBrand<"SyncableExcalidrawElement">;

export const isSyncableElement = (
  element: OrderedExcalidrawElement,
): element is SyncableExcalidrawElement => {
  if (element.isDeleted) {
    if (element.updated > Date.now() - DELETED_ELEMENT_TIMEOUT) {
      return true;
    }
    return false;
  }
  return !isInvisiblySmallElement(element);
};

export const getSyncableElements = (
  elements: readonly OrderedExcalidrawElement[],
) =>
  elements.filter((element) =>
    isSyncableElement(element),
  ) as SyncableExcalidrawElement[];

const FNV_SEED = 0x811c9dc5;
const FNV_PRIME = 16777619;
const XXH_SEED = 0x9e3779b1;
const XXH_PRIME = 2246822519;

const mixUint32 = (h: number, v: number, mul: number): number =>
  Math.imul(h ^ (v | 0), mul) >>> 0;

const mixString = (h: number, s: string, mul: number): number => {
  h = mixUint32(h, s.length, mul);
  for (let i = 0; i < s.length; i++) {
    h = mixUint32(h, s.charCodeAt(i), mul);
  }
  return h;
};

const mixNumber = (h: number, n: number, mul: number): number => {
  if (Number.isNaN(n)) {
    return mixUint32(h, 0x7fc00001, mul);
  }
  if (!Number.isFinite(n)) {
    return mixUint32(h, n > 0 ? 0x7f800001 : 0x7f800002, mul);
  }
  const normalized = Object.is(n, -0) ? 0 : n;
  const intPart = Math.trunc(normalized);
  const hi = Math.floor(intPart / 0x100000000);
  const lo = intPart | 0;
  const fracPart = Math.round((normalized - intPart) * 1e6);
  return mixUint32(mixUint32(mixUint32(h, hi, mul), lo, mul), fracPart, mul);
};

const mixElement = (
  h: number,
  element: ExcalidrawElement,
  mul: number,
): number => {
  h = mixString(h, element.id, mul);
  h = mixNumber(h, element.version, mul);
  h = mixNumber(h, element.versionNonce, mul);
  h = mixNumber(h, element.updated, mul);
  h = mixString(h, element.index ?? "", mul);
  h = mixUint32(h, element.isDeleted ? 1 : 0, mul);
  h = mixString(h, element.frameId ?? "", mul);
  h = mixNumber(h, element.angle, mul);

  // Treat null / undefined / [] boundElements identically so restoreElements
  // normalization (`null -> []`) does not cause spurious fingerprint misses.
  const boundElements = element.boundElements;
  const boundLen = boundElements ? boundElements.length : 0;
  h = mixUint32(h, boundLen, mul);
  if (boundElements) {
    for (let i = 0; i < boundElements.length; i++) {
      h = mixString(h, boundElements[i].id, mul);
      h = mixString(h, boundElements[i].type, mul);
    }
  }

  h = mixString(
    h,
    "containerId" in element && element.containerId ? element.containerId : "",
    mul,
  );
  h = mixNumber(
    h,
    "baseFontSize" in element && element.baseFontSize != null
      ? element.baseFontSize
      : -1,
    mul,
  );
  h = mixString(
    h,
    "startBinding" in element && element.startBinding
      ? element.startBinding.elementId
      : "",
    mul,
  );
  h = mixString(
    h,
    "endBinding" in element && element.endBinding
      ? element.endBinding.elementId
      : "",
    mul,
  );

  return h;
};

/**
 * Per-element sync signature capturing version, versionNonce, updated, index,
 * deletion flag, and post-merge structural repair fields without heap churn.
 */
export const getElementSyncSignature = (element: ExcalidrawElement): string => {
  const h1 = mixElement(FNV_SEED, element, FNV_PRIME);
  const h2 = mixElement(XXH_SEED, element, XXH_PRIME);
  return `${element.version}:${element.versionNonce}:${h1.toString(
    36,
  )}:${h2.toString(36)}`;
};

/**
 * Zero-per-element-allocation 64-bit scene fingerprint + element count.
 * Detects same-version LWW tie-breaks, deterministic re-indexing, structural
 * repairs, and lower-version-sum imports that `getSceneVersion` sum misses.
 */
export const getSceneSyncFingerprint = (
  elements: readonly ExcalidrawElement[],
): string => {
  let h1 = FNV_SEED;
  let h2 = XXH_SEED;
  for (let i = 0; i < elements.length; i++) {
    const element = elements[i];
    h1 = mixElement(h1, element, FNV_PRIME);
    h2 = mixElement(h2, element, XXH_PRIME);
  }
  return `${elements.length}:${h1.toString(36)}:${h2.toString(36)}`;
};

const BACKEND_V2_GET = import.meta.env.VITE_APP_BACKEND_V2_GET_URL;
const BACKEND_V2_POST = import.meta.env.VITE_APP_BACKEND_V2_POST_URL;

const generateRoomId = async () => {
  const buffer = new Uint8Array(ROOM_ID_BYTES);
  window.crypto.getRandomValues(buffer);
  return bytesToHexString(buffer);
};

export type EncryptedData = {
  data: ArrayBuffer;
  iv: Uint8Array;
};

export type SocketUpdateDataSource = {
  INVALID_RESPONSE: {
    type: WS_SUBTYPES.INVALID_RESPONSE;
  };
  SCENE_INIT: {
    type: WS_SUBTYPES.INIT;
    payload: {
      elements: readonly OrderedExcalidrawElement[];
    };
  };
  SCENE_UPDATE: {
    type: WS_SUBTYPES.UPDATE;
    payload: {
      elements: readonly OrderedExcalidrawElement[];
    };
  };
  MOUSE_LOCATION: {
    type: WS_SUBTYPES.MOUSE_LOCATION;
    payload: {
      socketId: SocketId;
      pointer: { x: number; y: number; tool: "pointer" | "laser" };
      button: "down" | "up";
      selectedElementIds: AppState["selectedElementIds"];
      username: string;
    };
  };
  USER_VISIBLE_SCENE_BOUNDS: {
    type: WS_SUBTYPES.USER_VISIBLE_SCENE_BOUNDS;
    payload: {
      socketId: SocketId;
      username: string;
      sceneBounds: SceneBounds;
    };
  };
  IDLE_STATUS: {
    type: WS_SUBTYPES.IDLE_STATUS;
    payload: {
      socketId: SocketId;
      userState: UserIdleState;
      username: string;
    };
  };
};

export type SocketUpdateDataIncoming =
  SocketUpdateDataSource[keyof SocketUpdateDataSource];

export type SocketUpdateData =
  SocketUpdateDataSource[keyof SocketUpdateDataSource] & {
    _brand: "socketUpdateData";
  };

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null && !Array.isArray(value);
};

const parseImportedBackendData = (decodedString: string): ImportedDataState => {
  const parsed: unknown = JSON.parse(decodedString);
  if (!isPlainObject(parsed)) {
    throw new Error("Invalid backend scene payload");
  }
  const data = parsed as ImportedDataState;
  return {
    elements: Array.isArray(data.elements) ? data.elements : null,
    appState: isPlainObject(data.appState) ? data.appState : null,
  };
};

const RE_COLLAB_LINK = /^#room=([a-zA-Z0-9_-]+),([a-zA-Z0-9_-]+)$/;

export const isCollaborationLink = (link: string) => {
  try {
    const hash = new URL(link).hash;
    return RE_COLLAB_LINK.test(hash);
  } catch {
    return false;
  }
};

export const getCollaborationLinkData = (link: string) => {
  let hash: string;
  try {
    hash = new URL(link).hash;
  } catch {
    return null;
  }
  const match = hash.match(RE_COLLAB_LINK);
  if (match && match[2].length !== 22) {
    window.alert(t("alerts.invalidEncryptionKey"));
    return null;
  }
  return match ? { roomId: match[1], roomKey: match[2] } : null;
};

export const generateCollaborationLinkData = async () => {
  const roomId = await generateRoomId();
  const roomKey = await generateEncryptionKey();

  if (!roomKey) {
    throw new Error("Couldn't generate room key");
  }

  return { roomId, roomKey };
};

export const getCollaborationLink = (data: {
  roomId: string;
  roomKey: string;
}) => {
  return `${window.location.origin}${window.location.pathname}#room=${data.roomId},${data.roomKey}`;
};

/**
 * Decodes shareLink data using the legacy buffer format.
 * @deprecated
 */
const legacy_decodeFromBackend = async ({
  buffer,
  decryptionKey,
}: {
  buffer: ArrayBuffer;
  decryptionKey: string;
}) => {
  let decrypted: ArrayBuffer;

  try {
    // Buffer should contain both the IV (fixed length) and encrypted data
    const iv = buffer.slice(0, IV_LENGTH_BYTES);
    const encrypted = buffer.slice(IV_LENGTH_BYTES, buffer.byteLength);
    decrypted = await decryptData(new Uint8Array(iv), encrypted, decryptionKey);
  } catch (error: any) {
    // Fixed IV (old format, backward compatibility)
    const fixedIv = new Uint8Array(IV_LENGTH_BYTES);
    decrypted = await decryptData(fixedIv, buffer, decryptionKey);
  }

  // We need to convert the decrypted array buffer to a string
  const string = new TextDecoder("utf-8").decode(new Uint8Array(decrypted));
  return parseImportedBackendData(string);
};

export const importFromBackend = async (
  id: string,
  decryptionKey: string,
): Promise<ImportedDataState> => {
  try {
    const response = await fetch(`${BACKEND_V2_GET}${encodeURIComponent(id)}`);

    if (!response.ok) {
      window.alert(t("alerts.importBackendFailed"));
      return {};
    }
    const buffer = await response.arrayBuffer();

    try {
      const { data: decodedBuffer } = await decompressData(
        new Uint8Array(buffer),
        {
          decryptionKey,
        },
      );
      return parseImportedBackendData(new TextDecoder().decode(decodedBuffer));
    } catch (error: unknown) {
      console.warn(
        "error when decoding shareLink data using the new format:",
        error,
      );
      return await legacy_decodeFromBackend({ buffer, decryptionKey });
    }
  } catch (error: unknown) {
    window.alert(t("alerts.importBackendFailed"));
    console.error(error);
    return {};
  }
};

type ExportToBackendResult =
  | { url: null; errorMessage: string }
  | { url: string; errorMessage: null };

export const exportToBackend = async (
  elements: readonly ExcalidrawElement[],
  appState: Partial<AppState>,
  files: BinaryFiles,
): Promise<ExportToBackendResult> => {
  const encryptionKey = await generateEncryptionKey("string");

  const payload = await compressData(
    new TextEncoder().encode(
      serializeAsJSON(elements, appState, files, "database"),
    ),
    { encryptionKey },
  );

  try {
    const filesMap = new Map<FileId, BinaryFileData>();
    for (const element of elements) {
      if (
        !element.isDeleted &&
        isInitializedImageElement(element) &&
        files &&
        Object.prototype.hasOwnProperty.call(files, element.fileId) &&
        files[element.fileId]
      ) {
        filesMap.set(element.fileId, files[element.fileId]);
      }
    }

    const filesToUpload = await encodeFilesForUpload({
      files: filesMap,
      encryptionKey,
      maxBytes: FILE_UPLOAD_MAX_BYTES,
    });

    const payloadBody =
      payload.byteOffset === 0 &&
      payload.byteLength === payload.buffer.byteLength
        ? payload.buffer
        : payload.slice().buffer;

    const response = await fetch(BACKEND_V2_POST, {
      method: "POST",
      body: payloadBody,
    });
    const json: unknown = await response.json();
    if (isPlainObject(json)) {
      if (json.error_class === "RequestTooLargeError") {
        return {
          url: null,
          errorMessage: t("alerts.couldNotCreateShareableLinkTooBig"),
        };
      }
      if (
        response.ok !== false &&
        (typeof json.id === "string" || typeof json.id === "number") &&
        String(json.id)
      ) {
        const url = new URL(window.location.href);
        // We need to store the key (and less importantly the id) as hash instead
        // of queryParam in order to never send it to the server
        url.hash = `json=${json.id},${encryptionKey}`;
        const urlString = url.toString();

        if (filesToUpload.length > 0) {
          const { erroredFiles } = await saveFilesToFirebase({
            prefix: `/files/shareLinks/${json.id}`,
            files: filesToUpload,
          });
          if (erroredFiles.length > 0) {
            return {
              url: null,
              errorMessage: t("alerts.couldNotCreateShareableLink"),
            };
          }
        }

        return { url: urlString, errorMessage: null };
      }
    }

    return { url: null, errorMessage: t("alerts.couldNotCreateShareableLink") };
  } catch (error: unknown) {
    console.error(error);

    return { url: null, errorMessage: t("alerts.couldNotCreateShareableLink") };
  }
};
