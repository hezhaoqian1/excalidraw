import { cleanup, render, waitFor } from "@testing-library/react";
import React from "react";
import { vi } from "vitest";

import { EVENT, resolvablePromise } from "@excalidraw/common";
import { newElement } from "@excalidraw/element";

import { editorJotaiStore } from "../editor-jotai";

import Library, {
  libraryItemsAtom,
  mergeLibraryItems,
  useHandleLibrary,
  validateLibraryUrl,
} from "./library";

import type App from "../components/App";
import type {
  ExcalidrawImperativeAPI,
  LibraryItem,
  LibraryItems,
} from "../types";
import type { LibraryPersistenceAdapter } from "./library";

describe("validateLibraryUrl", () => {
  it("should validate hostname & pathname", () => {
    // valid hostnames
    // -------------------------------------------------------------------------
    expect(
      validateLibraryUrl("https://www.excalidraw.com", ["excalidraw.com"]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com", ["excalidraw.com"]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://library.excalidraw.com", ["excalidraw.com"]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://library.excalidraw.com", [
        "library.excalidraw.com",
      ]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com/", ["excalidraw.com/"]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com", ["excalidraw.com/"]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com/", ["excalidraw.com"]),
    ).toBe(true);

    // valid pathnames
    // -------------------------------------------------------------------------
    expect(
      validateLibraryUrl("https://excalidraw.com/path", ["excalidraw.com"]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com/path/", ["excalidraw.com"]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com/specific/path", [
        "excalidraw.com/specific/path",
      ]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com/specific/path/", [
        "excalidraw.com/specific/path",
      ]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com/specific/path", [
        "excalidraw.com/specific/path/",
      ]),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://excalidraw.com/specific/path/other", [
        "excalidraw.com/specific/path",
      ]),
    ).toBe(true);

    // invalid hostnames
    // -------------------------------------------------------------------------
    expect(() =>
      validateLibraryUrl("https://xexcalidraw.com", ["excalidraw.com"]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://x-excalidraw.com", ["excalidraw.com"]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.comx", ["excalidraw.com"]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.comx", ["excalidraw.com"]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.com.mx", ["excalidraw.com"]),
    ).toThrow();
    // protocol must be https
    expect(() =>
      validateLibraryUrl("http://excalidraw.com.mx", ["excalidraw.com"]),
    ).toThrow();

    // invalid pathnames
    // -------------------------------------------------------------------------
    expect(() =>
      validateLibraryUrl("https://excalidraw.com/specific/other/path", [
        "excalidraw.com/specific/path",
      ]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.com/specific/paths", [
        "excalidraw.com/specific/path",
      ]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.com/specific/path-s", [
        "excalidraw.com/specific/path",
      ]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.com/some/specific/path", [
        "excalidraw.com/specific/path",
      ]),
    ).toThrow();
  });

  it("blocks regex wildcard spoofing, non-HTTPS/non-HTTP protocols, and path traversal (#106)", () => {
    // Regex dot-wildcard spoofing must be rejected
    expect(() =>
      validateLibraryUrl("https://excalidrawXcom/evil.excalidrawlib"),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidrawXcom/evil.excalidrawlib", [
        "excalidraw.com",
      ]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://librariesXexcalidraw.com/lib.excalidrawlib", [
        "libraries.excalidraw.com",
      ]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl(
        "https://rawXgithubusercontent.com/excalidraw/excalidraw-libraries/main/a.excalidrawlib",
      ),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://evil-excalidraw.com/lib.excalidrawlib"),
    ).toThrow();

    // Non-HTTP(S) protocols and unencrypted HTTP on HTTPS-only whitelist must be rejected
    const jsScheme = "javascript";
    expect(() =>
      validateLibraryUrl("ftp://libraries.excalidraw.com/lib.excalidrawlib"),
    ).toThrow();
    expect(() => validateLibraryUrl(`${jsScheme}:alert(1)`)).toThrow();
    expect(() => validateLibraryUrl("data:application/json,{}")).toThrow();
    expect(() => validateLibraryUrl("file:///etc/passwd")).toThrow();
    expect(() =>
      validateLibraryUrl("http://excalidraw.com/lib.excalidrawlib"),
    ).toThrow();

    // Path-prefix spoofing and traversal must be rejected
    expect(() =>
      validateLibraryUrl(
        "https://raw.githubusercontent.com/excalidraw/excalidraw-libraries-evil/main/a.excalidrawlib",
      ),
    ).toThrow();
    expect(() =>
      validateLibraryUrl(
        "https://raw.githubusercontent.com/excalidraw/excalidraw-libraries/../evil/a.excalidrawlib",
      ),
    ).toThrow();
    expect(() =>
      validateLibraryUrl(
        "https://raw.githubusercontent.com/excalidraw/excalidraw-libraries/%2e%2e/evil/a.excalidrawlib",
      ),
    ).toThrow();
    expect(() =>
      validateLibraryUrl(
        "https://raw.githubusercontent.com/excalidraw/excalidraw-libraries/..%2f..%2fevil/a.excalidrawlib",
      ),
    ).toThrow();
    expect(() =>
      validateLibraryUrl(
        "https://raw.githubusercontent.com/excalidraw/excalidraw-libraries/%2e%2e%5cevil/a.excalidrawlib",
      ),
    ).toThrow();

    // Userinfo credentials, non-default ports, and IP subdomain spoofing must be rejected
    expect(() =>
      validateLibraryUrl("https://evil.com@excalidraw.com/lib.excalidrawlib"),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.com@evil.com/lib.excalidrawlib"),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("https://excalidraw.com:8443/lib.excalidrawlib"),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("http://localhost:4000/lib.excalidrawlib", [
        "localhost:3000",
      ]),
    ).toThrow();
    expect(() =>
      validateLibraryUrl("http://evil.127.0.0.1/lib.excalidrawlib", [
        "127.0.0.1",
      ]),
    ).toThrow();

    // Legitimate URLs and localhost dev URLs remain allowed
    expect(
      validateLibraryUrl("https://excalidraw.com:443/lib.excalidrawlib"),
    ).toBe(true);
    expect(
      validateLibraryUrl(
        "https://libraries.excalidraw.com/libraries/foo.excalidrawlib",
      ),
    ).toBe(true);
    expect(
      validateLibraryUrl("https://sub.excalidraw.com/lib.excalidrawlib"),
    ).toBe(true);
    expect(
      validateLibraryUrl(
        "https://raw.githubusercontent.com/excalidraw/excalidraw-libraries/main/a.excalidrawlib",
      ),
    ).toBe(true);
    expect(
      validateLibraryUrl("http://localhost:3000/lib.excalidrawlib", [
        "localhost:3000",
      ]),
    ).toBe(true);
    expect(
      validateLibraryUrl("http://localhost:3000/lib.excalidrawlib", [
        "http://localhost:3000",
      ]),
    ).toBe(true);
  });
});

const makeLibraryItem = (
  id: string,
  elementId: string,
  versionNonce: number,
  name = id,
): LibraryItem => ({
  id,
  name,
  status: "unpublished",
  created: 1,
  elements: [
    {
      ...newElement({
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        versionNonce,
      }),
      id: elementId,
      versionNonce,
    },
  ],
});

const createMockApp = () => {
  const onLibraryChange = vi.fn();
  const setState = vi.fn();
  const focusContainer = vi.fn();
  const confirm = vi.fn().mockReturnValue(true);
  const mockApp = {
    props: { onLibraryChange },
    setState,
    focusContainer,
    ownerWindow: { confirm },
  };
  return {
    app: mockApp as unknown as App,
    onLibraryChange,
    setState,
    focusContainer,
    confirm,
  };
};

const createMockExcalidrawAPI = (library: Library, id = "editor-1") => {
  const updateScene = vi.fn();
  const api = {
    id,
    isDestroyed: false,
    updateLibrary: library.updateLibrary,
    updateScene,
  };
  return {
    api: api as unknown as ExcalidrawImperativeAPI,
    updateScene,
  };
};

describe("Library & useHandleLibrary hardening (#125)", () => {
  afterEach(() => {
    cleanup();
  });

  it("mergeLibraryItems deduplicates duplicate ids and duplicate element content inside otherItems", () => {
    const localExisting = makeLibraryItem("local-1", "el-local", 10);
    const firstById = makeLibraryItem("dup-id", "el-a", 101, "first-id");
    const secondSameIdDifferentEl = makeLibraryItem(
      "dup-id",
      "el-b",
      102,
      "second-id",
    );
    const sameIdAsLocal = makeLibraryItem(
      "local-1",
      "el-different",
      103,
      "shadow-local",
    );
    const firstByContent = makeLibraryItem("content-1", "el-same", 200);
    const secondSameContentDifferentId = makeLibraryItem(
      "content-2",
      "el-same",
      200,
    );
    const distinct = makeLibraryItem("unique-1", "el-unique", 300);

    const merged = mergeLibraryItems(
      [localExisting],
      [
        firstById,
        secondSameIdDifferentEl,
        sameIdAsLocal,
        firstByContent,
        secondSameContentDifferentId,
        distinct,
      ],
    );

    expect(merged.map((item) => item.id)).toEqual([
      "dup-id",
      "content-1",
      "unique-1",
      "local-1",
    ]);
    expect(merged[0].name).toBe("first-id");
    expect(merged[3].name).toBe("local-1");
  });

  it("Library.destroy() prevents in-flight and post-destroy setLibrary/updateLibrary from mutating state, atom, or prompting", async () => {
    const mock = createMockApp();
    const library = new Library(mock.app);

    const deferredSet = resolvablePromise<LibraryItems>();
    const deferredUpdate = resolvablePromise<LibraryItems>();

    const inFlightSet = library.setLibrary(deferredSet);
    const inFlightUpdate = library.updateLibrary({
      libraryItems: deferredUpdate,
      prompt: true,
    });

    // Separate Library whose direct updateLibrary({ prompt: true }) is in-flight
    const promptMock = createMockApp();
    const promptLibrary = new Library(promptMock.app);
    const deferredPromptSource = resolvablePromise<LibraryItems>();
    const inFlightPromptUpdate = promptLibrary.updateLibrary({
      libraryItems: deferredPromptSource,
      prompt: true,
    });

    library.destroy();
    promptLibrary.destroy();
    mock.onLibraryChange.mockClear();
    promptMock.onLibraryChange.mockClear();

    const sentinelAtomValue = {
      status: "loaded" as const,
      isInitialized: true,
      libraryItems: [makeLibraryItem("sentinel", "el-sentinel", 999)],
    };
    editorJotaiStore.set(libraryItemsAtom, sentinelAtomValue);

    deferredSet.resolve([makeLibraryItem("stale-set", "el-stale-1", 1)]);
    deferredUpdate.resolve([makeLibraryItem("stale-update", "el-stale-2", 2)]);
    deferredPromptSource.resolve([
      makeLibraryItem("stale-prompt", "el-stale-3", 3),
    ]);

    expect(await inFlightSet).toEqual([]);
    expect(await inFlightUpdate).toEqual([]);
    expect(await inFlightPromptUpdate).toEqual([]);

    expect(await library.getLatestLibrary()).toEqual([]);
    expect(await promptLibrary.getLatestLibrary()).toEqual([]);
    expect(mock.onLibraryChange).not.toHaveBeenCalled();
    expect(promptMock.onLibraryChange).not.toHaveBeenCalled();
    expect(mock.confirm).not.toHaveBeenCalled();
    expect(promptMock.confirm).not.toHaveBeenCalled();
    expect(mock.focusContainer).not.toHaveBeenCalled();
    expect(promptMock.focusContainer).not.toHaveBeenCalled();
    expect(editorJotaiStore.get(libraryItemsAtom)).toEqual(sentinelAtomValue);

    // Post-destroy calls are safe no-ops without prompting, opening sidebar, or unhandled rejections
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);
    try {
      expect(
        await library.updateLibrary({
          libraryItems: [makeLibraryItem("post", "el-post", 4)],
          prompt: true,
          openLibraryMenu: true,
        }),
      ).toEqual([]);
      expect(
        await library.updateLibrary({
          libraryItems: Promise.reject(new Error("post-destroy update error")),
        }),
      ).toEqual([]);
      expect(
        await library.setLibrary(
          Promise.reject(new Error("post-destroy set error")),
        ),
      ).toEqual([]);
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(mock.setState).not.toHaveBeenCalled();
      expect(mock.confirm).not.toHaveBeenCalled();
      expect(mock.focusContainer).not.toHaveBeenCalled();
      expect(mock.onLibraryChange).not.toHaveBeenCalled();
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
    }
  });

  it("useHandleLibrary catches failing adapter.load() and legacy getInitialLibraryItems updateLibrary rejections without unhandledRejection", async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on("unhandledRejection", onUnhandled);

    const consoleErrSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const consoleWarnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => {});

    const mock = createMockApp();
    const library = new Library(mock.app);
    const { api } = createMockExcalidrawAPI(library, "adapter-fail");

    const failingAdapter: LibraryPersistenceAdapter = {
      load: async () => {
        throw new Error("db load exploded");
      },
      save: async () => {},
    };

    const AdapterHost = () => {
      useHandleLibrary({ excalidrawAPI: api, adapter: failingAdapter });
      return null;
    };

    const rejectingUpdateApi = {
      id: "legacy-fail",
      isDestroyed: false,
      updateLibrary: vi
        .fn()
        .mockRejectedValue(new Error("legacy updateLibrary exploded")),
      updateScene: vi.fn(),
    } as unknown as ExcalidrawImperativeAPI;

    const LegacyHost = () => {
      useHandleLibrary({
        excalidrawAPI: rejectingUpdateApi,
        getInitialLibraryItems: async () => [
          makeLibraryItem("legacy-1", "el-leg", 11),
        ],
      });
      return null;
    };

    try {
      const adapterView = render(React.createElement(AdapterHost));
      const legacyView = render(React.createElement(LegacyHost));

      await waitFor(() => {
        expect(consoleErrSpy).toHaveBeenCalledWith(
          expect.stringContaining("error loading library"),
        );
        expect(consoleErrSpy).toHaveBeenCalledWith(
          expect.stringContaining("db load exploded"),
        );
        expect(consoleErrSpy).toHaveBeenCalledWith(
          expect.stringContaining("legacy updateLibrary exploded"),
        );
      });

      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandled).toEqual([]);

      adapterView.unmount();
      legacyView.unmount();
    } finally {
      library.destroy();
      process.off("unhandledRejection", onUnhandled);
      consoleErrSpy.mockRestore();
      consoleWarnSpy.mockRestore();
    }
  });

  it("useHandleLibrary removes hidden-tab focus listener and skips updateLibrary/history.replaceState on unmount", async () => {
    const originalHash = window.location.hash;
    const originalHiddenDescriptor = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "hidden",
    );
    const originalOwnHiddenDescriptor = Object.getOwnPropertyDescriptor(
      document,
      "hidden",
    );

    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => true,
    });
    window.history.replaceState(
      {},
      "",
      "#addLibrary=https%3A%2F%2Flibraries.excalidraw.com%2Fsample.excalidrawlib",
    );

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      blob: async () => new Blob(["{}"]),
    } as unknown as Response);
    const addListenerSpy = vi.spyOn(window, "addEventListener");
    const removeListenerSpy = vi.spyOn(window, "removeEventListener");
    const replaceStateSpy = vi.spyOn(window.history, "replaceState");

    const updateLibrary = vi.fn().mockResolvedValue([]);
    const updateScene = vi.fn();
    const mockApi = {
      id: "hidden-tab-editor",
      isDestroyed: false,
      updateLibrary,
      updateScene,
    } as unknown as ExcalidrawImperativeAPI;

    const Host = () => {
      useHandleLibrary({ excalidrawAPI: mockApi });
      return null;
    };

    try {
      const view = render(React.createElement(Host));

      const focusCall = addListenerSpy.mock.calls.find(
        ([eventName]) => eventName === "focus",
      );
      expect(focusCall).toBeDefined();
      const focusHandler = focusCall![1];

      replaceStateSpy.mockClear();
      view.unmount();

      expect(removeListenerSpy).toHaveBeenCalledWith("focus", focusHandler);

      window.dispatchEvent(new Event("focus"));
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(updateLibrary).not.toHaveBeenCalled();
      expect(updateScene).not.toHaveBeenCalled();
      expect(replaceStateSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
      addListenerSpy.mockRestore();
      removeListenerSpy.mockRestore();
      replaceStateSpy.mockRestore();
      if (originalOwnHiddenDescriptor) {
        Object.defineProperty(document, "hidden", originalOwnHiddenDescriptor);
      } else {
        delete (document as unknown as { hidden?: boolean }).hidden;
        if (originalHiddenDescriptor) {
          Object.defineProperty(
            Document.prototype,
            "hidden",
            originalHiddenDescriptor,
          );
        }
      }
      window.history.replaceState({}, "", originalHash || "#");
    }
  });

  it("isolates beforeunload saveCounter and lastSavedLibraryItemsHash across concurrent useHandleLibrary instances", async () => {
    const mockA = createMockApp();
    const libraryA = new Library(mockA.app);
    const { api: apiA } = createMockExcalidrawAPI(libraryA, "inst-A");

    const mockB = createMockApp();
    const libraryB = new Library(mockB.app);
    const { api: apiB } = createMockExcalidrawAPI(libraryB, "inst-B");

    const item1 = makeLibraryItem("shared-1", "el-shared-1", 77);

    let savedA: LibraryItems = [];
    const adapterA: LibraryPersistenceAdapter = {
      load: vi.fn(async () => ({ libraryItems: savedA })),
      save: vi.fn(async ({ libraryItems }) => {
        savedA = libraryItems;
      }),
    };

    let savedB: LibraryItems = [];
    const firstSaveGate = resolvablePromise<void>();
    let bSaveCalls = 0;
    const adapterB: LibraryPersistenceAdapter = {
      load: vi.fn(async () => ({ libraryItems: savedB })),
      save: vi.fn(async ({ libraryItems }) => {
        bSaveCalls++;
        if (bSaveCalls === 1) {
          await firstSaveGate;
        }
        savedB = libraryItems;
      }),
    };

    const HostA = () => {
      useHandleLibrary({ excalidrawAPI: apiA, adapter: adapterA });
      return null;
    };
    const HostB = () => {
      useHandleLibrary({ excalidrawAPI: apiB, adapter: adapterB });
      return null;
    };
    const HostC = () => {
      useHandleLibrary({ excalidrawAPI: null, adapter: adapterA });
      return null;
    };

    const viewA = render(React.createElement(HostA));
    const viewB = render(React.createElement(HostB));

    try {
      await waitFor(() => {
        expect(adapterA.load).toHaveBeenCalled();
        expect(adapterB.load).toHaveBeenCalled();
      });
      await libraryA.getLatestLibrary();
      await libraryB.getLatestLibrary();

      // Trigger a library update so Instance B enters adapterB.save() and blocks on firstSaveGate
      await libraryB.setLibrary([item1]);

      await waitFor(() => {
        expect(adapterB.save).toHaveBeenCalledTimes(1);
      });

      // Unmount Instance A while Instance B's save is still in-flight
      viewA.unmount();
      libraryA.destroy();

      // Instance B must STILL guard beforeunload
      const unloadDuringSave = new Event(EVENT.BEFORE_UNLOAD, {
        cancelable: true,
      });
      window.dispatchEvent(unloadDuringSave);
      expect(unloadDuringSave.defaultPrevented).toBe(true);

      // Finish Instance B's save -> beforeunload protection clears
      firstSaveGate.resolve();
      await waitFor(() => {
        const unloadAfterSave = new Event(EVENT.BEFORE_UNLOAD, {
          cancelable: true,
        });
        window.dispatchEvent(unloadAfterSave);
        expect(unloadAfterSave.defaultPrevented).toBe(false);
      });

      // Mounting and unmounting a separate hook instance must NOT zero Instance B's lastSavedLibraryItemsHash
      const viewC = render(React.createElement(HostC));
      viewC.unmount();

      // Re-emitting the identical library items must NOT trigger a redundant save on Instance B
      await libraryB.setLibrary([item1]);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(adapterB.save).toHaveBeenCalledTimes(1);
    } finally {
      firstSaveGate.resolve();
      viewA.unmount();
      viewB.unmount();
      libraryA.destroy();
      libraryB.destroy();
    }
  });
});
