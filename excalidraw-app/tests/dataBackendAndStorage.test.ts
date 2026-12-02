import { MIME_TYPES } from "@excalidraw/common";
import * as encodeModule from "@excalidraw/excalidraw/data/encode";
import * as encryptionModule from "@excalidraw/excalidraw/data/encryption";
import { t } from "@excalidraw/excalidraw/i18n";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { vi } from "vitest";

import type { FileId } from "@excalidraw/element/types";
import type { BinaryFiles, DataURL } from "@excalidraw/excalidraw/types";

import { STORAGE_KEYS } from "../app_constants";
import * as FileManagerModule from "../data/FileManager";
import * as firebaseModule from "../data/firebase";
import {
  exportToBackend,
  getCollaborationLinkData,
  importFromBackend,
  isCollaborationLink,
} from "../data/index";
import {
  importFromLocalStorage,
  importUsernameFromLocalStorage,
} from "../data/localStorage";

describe("Wave 12 #115: excalidraw-app/data/index.ts & localStorage.ts hardening", () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  describe("isCollaborationLink & getCollaborationLinkData", () => {
    it("returns false / null on invalid or relative URLs instead of throwing TypeError", () => {
      expect(isCollaborationLink("not a url")).toBe(false);
      expect(isCollaborationLink("")).toBe(false);
      expect(
        isCollaborationLink("/relative#room=abc,1234567890123456789012"),
      ).toBe(false);
      expect(
        isCollaborationLink(
          "https://excalidraw.com/#room=room1,1234567890123456789012",
        ),
      ).toBe(true);

      expect(getCollaborationLinkData("not a url")).toBeNull();
      expect(getCollaborationLinkData("")).toBeNull();
      expect(
        getCollaborationLinkData("/relative#room=abc,1234567890123456789012"),
      ).toBeNull();
      expect(
        getCollaborationLinkData(
          "https://excalidraw.com/#room=room1,1234567890123456789012",
        ),
      ).toEqual({
        roomId: "room1",
        roomKey: "1234567890123456789012",
      });
    });
  });

  describe("importFromBackend", () => {
    it("encodes id in fetch URL, awaits legacy_decodeFromBackend failures inside try/catch, and rejects non-object JSON payloads", async () => {
      const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      const rawId = "../secret?a=1#frag";
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
        ok: true,
        arrayBuffer: async () => new Uint8Array([9, 8, 7, 6]).buffer,
      } as unknown as Response);

      // Case 1: Both new decompress and legacy decrypt fail -> MUST NOT reject; must alert & return {}
      const decompressSpy = vi
        .spyOn(encodeModule, "decompressData")
        .mockRejectedValueOnce(new Error("new format failed"));
      const decryptSpy = vi
        .spyOn(encryptionModule, "decryptData")
        .mockRejectedValue(new Error("legacy decrypt failed"));

      const failedResult = await importFromBackend(rawId, "bad-key");
      expect(failedResult).toEqual({});
      expect(alertSpy).toHaveBeenCalledWith(t("alerts.importBackendFailed"));
      expect(String(fetchSpy.mock.calls[0][0])).toContain(
        encodeURIComponent(rawId),
      );
      expect(String(fetchSpy.mock.calls[0][0])).not.toContain("?a=1#frag");

      // Case 2: Decoded JSON is "null" / array -> caught, alerts & returns {}
      alertSpy.mockClear();
      decompressSpy.mockResolvedValueOnce({
        data: new TextEncoder().encode("null"),
        metadata: {},
      });
      const nullPayloadResult = await importFromBackend("id-null", "key");
      expect(nullPayloadResult).toEqual({});
      expect(alertSpy).toHaveBeenCalledWith(t("alerts.importBackendFailed"));

      // Case 3: Decoded JSON is an array "[1,2]" -> caught, alerts & returns {}
      alertSpy.mockClear();
      decompressSpy.mockResolvedValueOnce({
        data: new TextEncoder().encode("[1, 2]"),
        metadata: {},
      });
      const arrayPayloadResult = await importFromBackend("id-arr", "key");
      expect(arrayPayloadResult).toEqual({});
      expect(alertSpy).toHaveBeenCalledWith(t("alerts.importBackendFailed"));

      // Case 4: Valid object with valid elements & appState succeeds
      alertSpy.mockClear();
      decompressSpy.mockResolvedValueOnce({
        data: new TextEncoder().encode(
          JSON.stringify({ elements: [], appState: { theme: "dark" } }),
        ),
        metadata: {},
      });
      const validResult = await importFromBackend("id-ok", "key");
      expect(validResult).toEqual({
        elements: [],
        appState: { theme: "dark" },
      });
      expect(alertSpy).not.toHaveBeenCalled();

      decryptSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    });
  });

  describe("exportToBackend", () => {
    it("skips deleted/prototype files, uploads exact byte slice, skips saveFilesToFirebase when empty, and fails on null json or errored file uploads", async () => {
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const keySpy = vi
        .spyOn(encryptionModule, "generateEncryptionKey")
        .mockResolvedValue("1234567890123456789012");

      // Non-zero byteOffset sub-view inside a larger slab buffer!
      const slab = new Uint8Array([0xff, 0xfe, 10, 20, 30, 0xfd]);
      const subView = slab.subarray(2, 5); // [10, 20, 30], byteOffset = 2, byteLength = 3
      const compressSpy = vi
        .spyOn(encodeModule, "compressData")
        .mockResolvedValue(subView);

      const saveFilesSpy = vi
        .spyOn(firebaseModule, "saveFilesToFirebase")
        .mockResolvedValue({ savedFiles: [], erroredFiles: [] });

      const encodeFilesSpy = vi
        .spyOn(FileManagerModule, "encodeFilesForUpload")
        .mockImplementation(async ({ files }) =>
          Array.from(files.keys()).map((id) => ({
            id,
            buffer: new Uint8Array([1, 2]),
          })),
        );

      const fetchSpy = vi.spyOn(globalThis, "fetch");

      // Case 1: Deleted image + inherited prototype file -> 0 files uploaded, saveFilesToFirebase NOT called, exact slice sent
      const deletedImg = API.createElement({
        type: "image",
        id: "del-img",
        fileId: "deleted-file" as FileId,
        isDeleted: true,
      });
      const protoImg = API.createElement({
        type: "image",
        id: "proto-img",
        fileId: "inheritedFile" as FileId,
      });
      const filesWithDeletedAndProto = Object.assign(
        Object.create({
          inheritedFile: {
            id: "inheritedFile",
            mimeType: MIME_TYPES.png,
            dataURL: "data:image/png;base64,AA==" as DataURL,
            created: 1,
          },
        }),
        {
          "deleted-file": {
            id: "deleted-file" as FileId,
            mimeType: MIME_TYPES.png,
            dataURL: "data:image/png;base64,BB==" as DataURL,
            created: 1,
          },
        },
      ) as BinaryFiles;

      fetchSpy.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: "share-115" }),
      } as unknown as Response);

      const res1 = await exportToBackend(
        [deletedImg, protoImg],
        {},
        filesWithDeletedAndProto,
      );
      expect(res1.errorMessage).toBeNull();
      expect(res1.url).toContain("#json=share-115,1234567890123456789012");
      expect(encodeFilesSpy.mock.calls[0][0].files.size).toBe(0);
      expect(saveFilesSpy).not.toHaveBeenCalled();

      // Verify fetch body was the exact 3-byte slice [10, 20, 30], NOT the 6-byte slab
      const sentBody = fetchSpy.mock.calls[0][1]?.body as ArrayBuffer;
      expect(Array.from(new Uint8Array(sentBody))).toEqual([10, 20, 30]);

      // Case 2: Live image whose saveFilesToFirebase reports erroredFiles -> MUST return error instead of broken URL
      const liveImg = API.createElement({
        type: "image",
        id: "live-img",
        fileId: "live-file" as FileId,
      });
      const liveFiles: BinaryFiles = {
        ["live-file" as FileId]: {
          id: "live-file" as FileId,
          mimeType: MIME_TYPES.png,
          dataURL: "data:image/png;base64,CC==" as DataURL,
          created: 1,
        },
      };
      fetchSpy.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ id: "share-errored" }),
      } as unknown as Response);
      saveFilesSpy.mockResolvedValueOnce({
        savedFiles: [],
        erroredFiles: ["live-file" as FileId],
      });

      const res2 = await exportToBackend([liveImg], {}, liveFiles);
      expect(res2).toEqual({
        url: null,
        errorMessage: t("alerts.couldNotCreateShareableLink"),
      });

      // Case 3: Non-object JSON response ("null") -> returns error cleanly without crashing
      fetchSpy.mockResolvedValueOnce({
        ok: true,
        json: async () => null,
      } as unknown as Response);
      const res3 = await exportToBackend([], {}, {});
      expect(res3).toEqual({
        url: null,
        errorMessage: t("alerts.couldNotCreateShareableLink"),
      });

      keySpy.mockRestore();
      compressSpy.mockRestore();
      saveFilesSpy.mockRestore();
      encodeFilesSpy.mockRestore();
      errorSpy.mockRestore();
    });
  });

  describe("localStorage.ts hardening", () => {
    it("importUsernameFromLocalStorage returns null for null/non-object/non-string username payloads", () => {
      for (const corrupt of ["null", "[]", "{}", '{"username":123}', '"str"']) {
        localStorage.setItem(STORAGE_KEYS.LOCAL_STORAGE_COLLAB, corrupt);
        expect(importUsernameFromLocalStorage()).toBeNull();
      }

      localStorage.setItem(
        STORAGE_KEYS.LOCAL_STORAGE_COLLAB,
        JSON.stringify({ username: "Alice" }),
      );
      expect(importUsernameFromLocalStorage()).toBe("Alice");
    });

    it("importFromLocalStorage returns [] / null on corrupt non-array elements or non-object appState", () => {
      for (const badElements of ["null", "123", "{}", '"bad"']) {
        localStorage.setItem(STORAGE_KEYS.LOCAL_STORAGE_ELEMENTS, badElements);
        localStorage.removeItem(STORAGE_KEYS.LOCAL_STORAGE_APP_STATE);
        expect(importFromLocalStorage()).toEqual({
          elements: [],
          appState: null,
        });
      }

      for (const badAppState of ["null", "[1,2]", "42", '"bad"']) {
        localStorage.removeItem(STORAGE_KEYS.LOCAL_STORAGE_ELEMENTS);
        localStorage.setItem(STORAGE_KEYS.LOCAL_STORAGE_APP_STATE, badAppState);
        expect(importFromLocalStorage()).toEqual({
          elements: [],
          appState: null,
        });
      }

      const rect = API.createElement({ type: "rectangle", id: "ls-rect" });
      localStorage.setItem(
        STORAGE_KEYS.LOCAL_STORAGE_ELEMENTS,
        JSON.stringify([rect]),
      );
      localStorage.setItem(
        STORAGE_KEYS.LOCAL_STORAGE_APP_STATE,
        JSON.stringify({ theme: "dark" }),
      );
      const restored = importFromLocalStorage();
      expect(restored.elements).toHaveLength(1);
      expect(restored.elements[0].id).toBe("ls-rect");
      expect(restored.appState?.theme).toBe("dark");
    });
  });
});
