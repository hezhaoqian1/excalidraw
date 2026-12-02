import * as encodeModule from "@excalidraw/excalidraw/data/encode";
import { getDefaultAppState } from "@excalidraw/excalidraw/appState";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { vi } from "vitest";

import type { FileId } from "@excalidraw/element/types";
import type {
  BinaryFileData,
  DataURL,
  NormalizedZoomValue,
} from "@excalidraw/excalidraw/types";

import { SAVE_TO_LOCAL_STORAGE_TIMEOUT, STORAGE_KEYS } from "../app_constants";
import { FileManager, encodeFilesForUpload } from "../data/FileManager";
import { FileStatusStore } from "../data/fileStatusStore";
import { LocalData } from "../data/LocalData";
import {
  isBrowserStorageStateNewer,
  resetBrowserStateVersions,
  updateBrowserStateVersion,
} from "../data/tabSync";

const idbMocks = vi.hoisted(() => ({
  createStore: vi.fn(() => "mock-store"),
  entries: vi.fn(async () => [] as [unknown, unknown][]),
  del: vi.fn(async (_id: unknown, _store?: unknown) => undefined),
  getMany: vi.fn(async () => [] as unknown[]),
  set: vi.fn(async () => undefined),
  setMany: vi.fn(async () => undefined),
  get: vi.fn(async () => undefined),
}));

vi.mock("idb-keyval", () => ({
  createStore: idbMocks.createStore,
  entries: idbMocks.entries,
  del: idbMocks.del,
  getMany: idbMocks.getMany,
  set: idbMocks.set,
  setMany: idbMocks.setMany,
  get: idbMocks.get,
}));

const createIdleAppState = () => ({
  ...getDefaultAppState(),
  width: 800,
  height: 600,
  offsetLeft: 0,
  offsetTop: 0,
  zoom: { value: 1 as NormalizedZoomValue },
  cursorButton: "up" as const,
  selectedElementsAreBeingDragged: false,
  isResizing: false,
  isRotating: false,
  isCropping: false,
});

const createFileData = (
  id: FileId,
  overrides?: Partial<BinaryFileData>,
): BinaryFileData => ({
  id,
  mimeType: "image/png",
  dataURL: "data:image/png;base64,iVBORw0KGgo=" as DataURL,
  created: 1000,
  lastRetrieved: 1000,
  ...overrides,
});

describe("LocalData, tabSync & FileManager hardening (#110)", () => {
  beforeEach(() => {
    localStorage.clear();
    resetBrowserStateVersions();
    LocalData.resumeSave("collaboration");
    LocalData.fileStorage.reset();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    LocalData.resumeSave("collaboration");
    vi.restoreAllMocks();
  });

  it("cancels pending debounced _save on pauseSave and skips flushSave while locked, while still flushing solo work when document.hidden", () => {
    vi.useFakeTimers();

    const saveFilesSpy = vi
      .spyOn(LocalData.fileStorage, "saveFiles")
      .mockResolvedValue({
        savedFiles: new Map(),
        erroredFiles: new Map(),
      });
    const onFilesSaved = vi.fn();
    const rect = API.createElement({
      type: "rectangle",
      id: "ld110-rect",
      x: 10,
      y: 20,
    });
    const idleAppState = createIdleAppState();

    // Schedule a debounced solo save, then join collab (pauseSave) before the 300ms timeout fires
    LocalData.save([rect], idleAppState, {}, onFilesSaved);
    vi.advanceTimersByTime(SAVE_TO_LOCAL_STORAGE_TIMEOUT - 100);
    expect(
      localStorage.getItem(STORAGE_KEYS.LOCAL_STORAGE_ELEMENTS),
    ).toBeNull();

    LocalData.pauseSave("collaboration");

    // Calling flushSave() while collab-locked must be a no-op
    LocalData.flushSave();
    // Advancing well past the debounce window must NOT write to localStorage
    vi.advanceTimersByTime(SAVE_TO_LOCAL_STORAGE_TIMEOUT * 3);

    expect(
      localStorage.getItem(STORAGE_KEYS.LOCAL_STORAGE_ELEMENTS),
    ).toBeNull();
    expect(saveFilesSpy).not.toHaveBeenCalled();
    expect(onFilesSaved).not.toHaveBeenCalled();

    // Resuming solo mode: switching tabs (document.hidden = true) must still allow flushSave()
    LocalData.resumeSave("collaboration");
    LocalData.save([rect], idleAppState, {}, onFilesSaved);
    const hiddenSpy = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    try {
      LocalData.flushSave();
    } finally {
      hiddenSpy.mockRestore();
    }

    expect(
      localStorage.getItem(STORAGE_KEYS.LOCAL_STORAGE_ELEMENTS),
    ).not.toBeNull();
    expect(saveFilesSpy).toHaveBeenCalledTimes(1);
  });

  it("catches IndexedDB setMany and del rejections cleanly without unhandled rejections or aborting remaining obsolete deletions", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const unhandledRejections: unknown[] = [];
    const onUnhandledRejection = (reason: unknown) => {
      unhandledRejections.push(reason);
    };
    process.on("unhandledRejection", onUnhandledRejection);

    try {
      const f1 = "file-110-setmany" as FileId;
      const fileData = createFileData(f1);
      idbMocks.getMany.mockResolvedValueOnce([fileData]);
      idbMocks.setMany.mockRejectedValueOnce(new Error("IDB quota exceeded"));

      const getResult = await LocalData.fileStorage.getFiles([f1]);
      // Allow any microtasks to flush so an unawaited rejection would surface
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(getResult.loadedFiles).toHaveLength(1);
      expect(getResult.loadedFiles[0].id).toBe(f1);
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(unhandledRejections).toHaveLength(0);

      // clearObsoleteFiles: del failure on old1 must not leak unhandled rejection or skip old2
      warnSpy.mockClear();
      const old1 = "file-110-old-1" as FileId;
      const old2 = "file-110-old-2" as FileId;
      const active = "file-110-active" as FileId;
      const twoDaysAgo = Date.now() - 48 * 3600 * 1000;

      idbMocks.entries.mockResolvedValueOnce([
        [old1, createFileData(old1, { lastRetrieved: twoDaysAgo })],
        [old2, createFileData(old2, { lastRetrieved: twoDaysAgo })],
        [active, createFileData(active, { lastRetrieved: twoDaysAgo })],
      ]);
      idbMocks.del.mockImplementation(async (id: unknown) => {
        if (id === old1) {
          throw new Error("IDB delete failed");
        }
      });

      await LocalData.fileStorage.clearObsoleteFiles({
        currentFileIds: [active],
      });
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(idbMocks.del).toHaveBeenCalledWith(old1, "mock-store");
      expect(idbMocks.del).toHaveBeenCalledWith(old2, "mock-store");
      expect(idbMocks.del).not.toHaveBeenCalledWith(active, "mock-store");
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(unhandledRejections).toHaveLength(0);
    } finally {
      process.off("unhandledRejection", onUnhandledRejection);
      warnSpy.mockRestore();
    }
  });

  it("handles corrupt, non-numeric, and inaccessible localStorage cleanly in isBrowserStorageStateNewer", () => {
    // Corrupt JSON must not throw SyntaxError
    localStorage.setItem(STORAGE_KEYS.VERSION_DATA_STATE, "{broken");
    expect(isBrowserStorageStateNewer(STORAGE_KEYS.VERSION_DATA_STATE)).toBe(
      false,
    );

    // Non-numeric JSON primitives/objects must return false (never coerce null > -1 to true)
    for (const badValue of ["null", "{}", "[]", "true", '"abc"']) {
      localStorage.setItem(STORAGE_KEYS.VERSION_DATA_STATE, badValue);
      expect(isBrowserStorageStateNewer(STORAGE_KEYS.VERSION_DATA_STATE)).toBe(
        false,
      );
    }

    // SecurityError / restricted storage access must return false without throwing
    const getItemSpy = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new DOMException("Storage access denied", "SecurityError");
      });
    try {
      expect(isBrowserStorageStateNewer(STORAGE_KEYS.VERSION_DATA_STATE)).toBe(
        false,
      );
    } finally {
      getItemSpy.mockRestore();
    }

    // Valid newer numeric timestamp still returns true
    localStorage.setItem(
      STORAGE_KEYS.VERSION_DATA_STATE,
      JSON.stringify(Date.now() + 10_000),
    );
    expect(isBrowserStorageStateNewer(STORAGE_KEYS.VERSION_DATA_STATE)).toBe(
      true,
    );
  });

  it("resets loading status on FileManager.getFiles rejection so retries succeed, skips empty saveFiles, and pre-checks maxBytes before compressData", async () => {
    const fileId = "fm-110-retry" as FileId;
    const fileData = createFileData(fileId);
    const statusUpdates: Array<[FileId, "loading" | "loaded" | "error"]> = [];
    const getFilesImpl = vi
      .fn()
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce({
        loadedFiles: [fileData],
        erroredFiles: new Map<FileId, true>(),
      });
    const saveFilesImpl = vi.fn().mockResolvedValue({
      savedFiles: new Map<FileId, BinaryFileData>(),
      erroredFiles: new Map<FileId, BinaryFileData>(),
    });

    const fm = new FileManager({
      getFiles: getFilesImpl,
      saveFiles: saveFilesImpl,
      onFileStatusChange: (updates) => {
        statusUpdates.push(...updates);
        FileStatusStore.updateStatuses(updates);
      },
    });

    // 1. Rejection must clear "loading" status to "error" and leave file untracked for retry
    await expect(fm.getFiles([fileId])).rejects.toThrow("network down");
    expect(statusUpdates).toEqual([
      [fileId, "loading"],
      [fileId, "error"],
    ]);
    expect(FileStatusStore.getSnapshot().value.get(fileId)).toBe("error");
    expect(fm.isFileTracked(fileId)).toBe(false);

    // Retry must succeed and mark file as "loaded"
    const retried = await fm.getFiles([fileId]);
    expect(retried.loadedFiles).toEqual([fileData]);
    expect(FileStatusStore.getSnapshot().value.get(fileId)).toBe("loaded");

    // 2. Empty saveFiles (no addedFiles) must short-circuit without calling _saveFiles
    const emptySaveResult = await fm.saveFiles({ elements: [], files: {} });
    expect(saveFilesImpl).not.toHaveBeenCalled();
    expect(emptySaveResult.savedFiles.size).toBe(0);
    expect(emptySaveResult.erroredFiles.size).toBe(0);

    // LocalData.fileStorage.saveFiles with no images must NOT bump VERSION_FILES
    localStorage.removeItem(STORAGE_KEYS.VERSION_FILES);
    await LocalData.fileStorage.saveFiles({ elements: [], files: {} });
    expect(localStorage.getItem(STORAGE_KEYS.VERSION_FILES)).toBeNull();

    // 3. encodeFilesForUpload must check maxBytes BEFORE calling compressData
    const compressSpy = vi.spyOn(encodeModule, "compressData");
    try {
      const oversizedFiles = new Map<FileId, BinaryFileData>([
        [
          "oversized-110" as FileId,
          createFileData("oversized-110" as FileId, {
            dataURL: `data:image/png;base64,${"A".repeat(256)}` as DataURL,
          }),
        ],
      ]);
      await expect(
        encodeFilesForUpload({
          files: oversizedFiles,
          maxBytes: 64,
          encryptionKey: "test-key",
        }),
      ).rejects.toThrow();
      expect(compressSpy).not.toHaveBeenCalled();
    } finally {
      compressSpy.mockRestore();
    }
  });

  it("advances updateBrowserStateVersion monotonically across same-ms updates, backward clock skew, and ahead storage (#128)", () => {
    let now = 10_000;
    const dateNowSpy = vi.spyOn(Date, "now").mockImplementation(() => now);

    try {
      // Initial update writes Date.now()
      updateBrowserStateVersion(STORAGE_KEYS.VERSION_DATA_STATE);
      const v1 = JSON.parse(
        localStorage.getItem(STORAGE_KEYS.VERSION_DATA_STATE)!,
      );
      expect(v1).toBe(10_000);

      // Same-ms rapid update must advance strictly past v1
      updateBrowserStateVersion(STORAGE_KEYS.VERSION_DATA_STATE);
      const v2 = JSON.parse(
        localStorage.getItem(STORAGE_KEYS.VERSION_DATA_STATE)!,
      );
      expect(v2).toBeGreaterThan(v1);

      // Backward clock skew must still advance strictly past v2
      now = 5_000;
      updateBrowserStateVersion(STORAGE_KEYS.VERSION_DATA_STATE);
      const v3 = JSON.parse(
        localStorage.getItem(STORAGE_KEYS.VERSION_DATA_STATE)!,
      );
      expect(v3).toBeGreaterThan(v2);

      // Another tab with clock far ahead in localStorage: our update must advance past storage
      localStorage.setItem(
        STORAGE_KEYS.VERSION_DATA_STATE,
        JSON.stringify(50_000),
      );
      updateBrowserStateVersion(STORAGE_KEYS.VERSION_DATA_STATE);
      const v4 = JSON.parse(
        localStorage.getItem(STORAGE_KEYS.VERSION_DATA_STATE)!,
      );
      expect(v4).toBeGreaterThan(50_000);
      expect(isBrowserStorageStateNewer(STORAGE_KEYS.VERSION_DATA_STATE)).toBe(
        false,
      );
    } finally {
      dateNowSpy.mockRestore();
    }
  });

  it("resets all in-memory browser state versions and remaining keys even when localStorage.setItem throws (#128)", () => {
    // Seed both keys to high versions
    updateBrowserStateVersion(STORAGE_KEYS.VERSION_DATA_STATE);
    updateBrowserStateVersion(STORAGE_KEYS.VERSION_FILES);

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const origSetItem = localStorage.setItem.bind(localStorage);
    let firstCall = true;
    const setItemSpy = vi
      .spyOn(localStorage, "setItem")
      .mockImplementation((key: string, value: string) => {
        if (firstCall && key === STORAGE_KEYS.VERSION_DATA_STATE) {
          firstCall = false;
          throw new DOMException("Quota exceeded", "QuotaExceededError");
        }
        return origSetItem(key, value);
      });

    try {
      resetBrowserStateVersions();

      expect(errSpy).toHaveBeenCalledTimes(1);
      // Second key in localStorage must still have been reset to -1
      expect(localStorage.getItem(STORAGE_KEYS.VERSION_FILES)).toBe("-1");
    } finally {
      setItemSpy.mockRestore();
      errSpy.mockRestore();
    }

    // Both in-memory LOCAL_STATE_VERSIONS must have been reset to -1, so stored 0 is newer!
    localStorage.setItem(STORAGE_KEYS.VERSION_DATA_STATE, JSON.stringify(0));
    localStorage.setItem(STORAGE_KEYS.VERSION_FILES, JSON.stringify(0));
    expect(isBrowserStorageStateNewer(STORAGE_KEYS.VERSION_DATA_STATE)).toBe(
      true,
    );
    expect(isBrowserStorageStateNewer(STORAGE_KEYS.VERSION_FILES)).toBe(true);
  });
});
