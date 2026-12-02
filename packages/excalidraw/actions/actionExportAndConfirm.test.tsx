import { vi } from "vitest";

import { KEYS, resolvablePromise } from "@excalidraw/common";

import { getDefaultAppState } from "../appState";
import {
  openConfirmModal,
  overwriteConfirmStateAtom,
} from "../components/OverwriteConfirm/OverwriteConfirmState";
import { editorJotaiStore } from "../editor-jotai";

import {
  actionLoadScene,
  actionSaveFileToDisk,
  actionSaveToActiveFile,
} from "./actionExport";

import type { JSONExportData } from "../data/json";
import type {
  AppClassProperties,
  AppState,
  ExcalidrawProps,
  OnExportProgress,
} from "../types";

const { mockSaveAsJSON, mockLoadFromJSON, mockResaveAsImageWithScene } =
  vi.hoisted(() => ({
    mockSaveAsJSON: vi.fn(),
    mockLoadFromJSON: vi.fn(),
    mockResaveAsImageWithScene: vi.fn(),
  }));

vi.mock("../data", () => ({
  saveAsJSON: mockSaveAsJSON,
  loadFromJSON: mockLoadFromJSON,
}));

vi.mock("../data/resave", () => ({
  resaveAsImageWithScene: mockResaveAsImageWithScene,
}));

const createMockApp = (overrides?: {
  name?: string;
  isLoading?: boolean;
  onExport?: ExcalidrawProps["onExport"];
  onStateChange?: AppClassProperties["onStateChange"];
}) => {
  const setAppState = vi.fn();
  const state: AppState = {
    ...getDefaultAppState(),
    width: 1000,
    height: 800,
    offsetTop: 0,
    offsetLeft: 0,
    isLoading: overrides?.isLoading ?? false,
  };
  const onStateChange =
    overrides?.onStateChange ??
    (vi.fn(() =>
      Promise.resolve(state),
    ) as unknown as AppClassProperties["onStateChange"]);

  const app = {
    getName: vi.fn(() => overrides?.name ?? "test-scene"),
    files: {},
    props: {
      onExport: overrides?.onExport,
    },
    state,
    setAppState,
    onStateChange,
  } as unknown as AppClassProperties;

  return { app, setAppState, state, onStateChange };
};

const createKeyEvent = (init: {
  key: string;
  shiftKey?: boolean;
  ctrlOrCmd?: boolean;
}): KeyboardEvent => {
  return {
    key: init.key,
    shiftKey: init.shiftKey ?? false,
    [KEYS.CTRL_OR_CMD]: init.ctrlOrCmd ?? false,
  } as unknown as KeyboardEvent;
};

describe("actionExport & OverwriteConfirmState hardening (#127)", () => {
  beforeEach(() => {
    mockSaveAsJSON.mockReset();
    mockLoadFromJSON.mockReset();
    mockResaveAsImageWithScene.mockReset();
    editorJotaiStore.set(overwriteConfirmStateAtom, { active: false });
  });

  it("scopes export lock per App instance and releases lock after errors", async () => {
    const appA = createMockApp({ name: "scene-A" });
    const appB = createMockApp({ name: "scene-B" });
    const saveAGate = resolvablePromise<{ fileHandle: null }>();
    const saveBGate = resolvablePromise<{ fileHandle: null }>();

    mockSaveAsJSON.mockImplementationOnce(async () => saveAGate);
    mockSaveAsJSON.mockImplementationOnce(async () => saveBGate);

    const pendingA = actionSaveFileToDisk.perform(
      [],
      appA.state,
      null,
      appA.app,
    );

    const consoleErrSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      // Same appA is blocked while its own save is in-flight
      const blockedA1 = await actionSaveFileToDisk.perform(
        [],
        appA.state,
        null,
        appA.app,
      );
      const blockedA2 = await actionSaveToActiveFile.perform(
        [],
        appA.state,
        null,
        appA.app,
      );
      expect(blockedA1).toBe(false);
      expect(blockedA2).toBe(false);

      // Independent appB must NOT be blocked by appA's in-flight export
      const pendingB = actionSaveFileToDisk.perform(
        [],
        appB.state,
        null,
        appB.app,
      );
      expect(mockSaveAsJSON).toHaveBeenCalledTimes(2);

      saveBGate.resolve({ fileHandle: null });
      const resultB = await pendingB;
      expect(resultB).not.toBe(false);

      // Reject appA's first save and confirm appA unlocks cleanly
      saveAGate.reject(new Error("disk write failed"));
      const resultAError = await pendingA;
      expect(resultAError).not.toBe(false);

      mockSaveAsJSON.mockResolvedValueOnce({ fileHandle: null });
      const resultARetry = await actionSaveToActiveFile.perform(
        [],
        appA.state,
        null,
        appA.app,
      );
      expect(resultARetry).not.toBe(false);
      expect(mockSaveAsJSON).toHaveBeenCalledTimes(3);
    } finally {
      saveAGate.resolve({ fileHandle: null });
      saveBGate.resolve({ fileHandle: null });
      await pendingA.catch(() => {});
      consoleErrSpy.mockRestore();
    }
  });

  it("aborts cleanly while app.state.isLoading is true without hanging and cleans up abort listener", async () => {
    let capturedDataPromise: Promise<JSONExportData> | null = null;
    let capturedSignal: AbortSignal | null = null;
    const exportPromiseGate = resolvablePromise<void>();
    const neverResolvingStateChange = vi.fn(
      () => new Promise<AppState>(() => {}),
    ) as unknown as AppClassProperties["onStateChange"];

    const appLoading = createMockApp({
      isLoading: true,
      onStateChange: neverResolvingStateChange,
      onExport: (_type, _data, { signal }) => {
        capturedSignal = signal;
        return exportPromiseGate;
      },
    });

    const abortErr = Object.assign(new Error("cancelled"), {
      name: "AbortError",
    });
    mockSaveAsJSON.mockImplementationOnce(
      async ({ data }: { data: Promise<JSONExportData> }) => {
        capturedDataPromise = data;
        throw abortErr;
      },
    );

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await actionSaveFileToDisk.perform(
        [],
        appLoading.state,
        null,
        appLoading.app,
      );

      expect(capturedSignal).not.toBeNull();
      expect(capturedSignal!.aborted).toBe(true);
      expect(capturedDataPromise).not.toBeNull();

      // Must resolve immediately instead of hanging on neverResolvingStateChange
      const resolvedData = await Promise.race([
        capturedDataPromise!,
        new Promise<"TIMEOUT">((resolve) =>
          setTimeout(() => resolve("TIMEOUT"), 200),
        ),
      ]);
      expect(resolvedData).not.toBe("TIMEOUT");
      expect(errSpy).not.toHaveBeenCalled();

      // Also verify abort listener is removed when isLoading finishes normally
      const loadingDoneGate = resolvablePromise<AppState>();
      let normalSignal: AbortSignal | null = null;
      let removeAbortSpy: ReturnType<typeof vi.spyOn> | null = null;
      const appNormal = createMockApp({
        isLoading: true,
        onStateChange: vi.fn(
          () => loadingDoneGate,
        ) as unknown as AppClassProperties["onStateChange"],
        onExport: (_type, _data, { signal }) => {
          normalSignal = signal;
          removeAbortSpy = vi.spyOn(signal, "removeEventListener");
        },
      });
      mockSaveAsJSON.mockImplementationOnce(
        async ({ data }: { data: Promise<JSONExportData> }) => {
          await data;
          return { fileHandle: null };
        },
      );

      const normalSave = actionSaveFileToDisk.perform(
        [],
        appNormal.state,
        null,
        appNormal.app,
      );
      loadingDoneGate.resolve({ ...appNormal.state, isLoading: false });
      await normalSave;

      expect(normalSignal).not.toBeNull();
      expect(removeAbortSpy).not.toBeNull();
      expect(removeAbortSpy!).toHaveBeenCalledWith(
        "abort",
        expect.any(Function),
      );
    } finally {
      exportPromiseGate.resolve();
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  it("handles abort on custom AsyncIterable without .return() without throwing TypeError", async () => {
    let capturedDataPromise: Promise<JSONExportData> | null = null;
    const yieldGate = resolvablePromise<void>();
    const stepTwoReached = vi.fn();

    // Custom AsyncIterable deliberately lacking a .return() method
    const customAsyncIterable: AsyncIterable<OnExportProgress> = {
      [Symbol.asyncIterator]() {
        let index = 0;
        return {
          async next() {
            if (index === 0) {
              index++;
              await yieldGate;
              return {
                done: false,
                value: {
                  type: "progress" as const,
                  message: "step 1",
                  progress: 0.5,
                },
              };
            }
            stepTwoReached();
            return { done: true, value: undefined };
          },
        };
      },
    };

    const app = createMockApp({
      isLoading: false,
      onExport: () =>
        customAsyncIterable as unknown as ReturnType<
          NonNullable<ExcalidrawProps["onExport"]>
        >,
    });

    const abortErr = Object.assign(new Error("user cancelled"), {
      name: "AbortError",
    });
    mockSaveAsJSON.mockImplementationOnce(
      async ({ data }: { data: Promise<JSONExportData> }) => {
        capturedDataPromise = data;
        throw abortErr;
      },
    );

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await actionSaveFileToDisk.perform([], app.state, null, app.app);
      expect(capturedDataPromise).not.toBeNull();
      // Unblock first chunk after signal is already aborted
      yieldGate.resolve();
      await capturedDataPromise!;

      expect(errSpy).not.toHaveBeenCalled();
      expect(app.setAppState).not.toHaveBeenCalled();
      expect(stepTwoReached).not.toHaveBeenCalled();
    } finally {
      yieldGate.resolve();
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  it("invokes .return() exactly once when aborting an async iterable-iterator inside for-await", async () => {
    let capturedDataPromise: Promise<JSONExportData> | null = null;
    const yieldGate = resolvablePromise<void>();
    let closeCount = 0;

    const iterableIterator = {
      index: 0,
      [Symbol.asyncIterator]() {
        return this;
      },
      async next() {
        if (this.index === 0) {
          this.index++;
          await yieldGate;
          return {
            done: false as const,
            value: {
              type: "progress" as const,
              message: "step 1",
              progress: 0.5,
            },
          };
        }
        return { done: true as const, value: undefined };
      },
      async return() {
        closeCount++;
        return { done: true as const, value: undefined };
      },
    };

    const app = createMockApp({
      isLoading: false,
      onExport: () =>
        iterableIterator as unknown as ReturnType<
          NonNullable<ExcalidrawProps["onExport"]>
        >,
    });

    const abortErr = Object.assign(new Error("user cancelled"), {
      name: "AbortError",
    });
    mockSaveAsJSON.mockImplementationOnce(
      async ({ data }: { data: Promise<JSONExportData> }) => {
        capturedDataPromise = data;
        throw abortErr;
      },
    );

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await actionSaveFileToDisk.perform([], app.state, null, app.app);
      expect(capturedDataPromise).not.toBeNull();
      yieldGate.resolve();
      await capturedDataPromise!;

      expect(closeCount).toBe(1);
      expect(errSpy).not.toHaveBeenCalled();
    } finally {
      yieldGate.resolve();
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  it("awaits cross-realm PromiseLike onExport results via isPromiseLike", async () => {
    let resolvedThenable = false;
    const thenableGate = resolvablePromise<void>();
    const trackedPromise = thenableGate.then(() => {
      resolvedThenable = true;
    });
    // Cross-realm iframe Promise shape (has then/catch/finally, not instanceof Promise)
    const crossRealmPromise = {
      then: trackedPromise.then.bind(trackedPromise),
      catch: trackedPromise.catch.bind(trackedPromise),
      finally: trackedPromise.finally.bind(trackedPromise),
    };
    expect(crossRealmPromise instanceof Promise).toBe(false);

    const app = createMockApp({
      isLoading: false,
      onExport: () =>
        crossRealmPromise as unknown as ReturnType<
          NonNullable<ExcalidrawProps["onExport"]>
        >,
    });

    mockSaveAsJSON.mockImplementationOnce(
      async ({ data }: { data: Promise<JSONExportData> }) => {
        await data;
        return { fileHandle: null };
      },
    );

    const savePromise = actionSaveFileToDisk.perform(
      [],
      app.state,
      null,
      app.app,
    );
    await Promise.resolve();
    expect(resolvedThenable).toBe(false);

    thenableGate.resolve();
    await savePromise;
    expect(resolvedThenable).toBe(true);
    expect(app.setAppState).toHaveBeenCalled();
  });

  it("matches CapsLock Ctrl+S and Ctrl+O shortcuts in keyTest without hijacking Ctrl+Shift+O", () => {
    expect(
      actionSaveToActiveFile.keyTest!(
        createKeyEvent({ key: "S", ctrlOrCmd: true, shiftKey: false }),
      ),
    ).toBe(true);
    expect(
      actionSaveToActiveFile.keyTest!(
        createKeyEvent({ key: "S", ctrlOrCmd: true, shiftKey: true }),
      ),
    ).toBe(false);

    expect(
      actionLoadScene.keyTest!(
        createKeyEvent({ key: "O", ctrlOrCmd: true, shiftKey: false }),
      ),
    ).toBe(true);
    expect(
      actionLoadScene.keyTest!(
        createKeyEvent({ key: "O", ctrlOrCmd: true, shiftKey: true }),
      ),
    ).toBe(false);
  });

  it("actionLoadScene handles non-Error rejections (null, string) cleanly without throwing TypeError", async () => {
    const app = createMockApp();

    mockLoadFromJSON.mockRejectedValueOnce(null);
    const nullResult = await actionLoadScene.perform(
      [],
      app.state,
      null,
      app.app,
    );
    expect(nullResult).not.toBe(false);
    if (nullResult) {
      expect(nullResult.appState?.errorMessage).toBe("null");
    }

    mockLoadFromJSON.mockRejectedValueOnce("load failed string");
    const stringResult = await actionLoadScene.perform(
      [],
      app.state,
      null,
      app.app,
    );
    expect(stringResult).not.toBe(false);
    if (stringResult) {
      expect(stringResult.appState?.errorMessage).toBe("load failed string");
    }
  });

  it("openConfirmModal settles superseded modals, ignores stale callbacks, and resets atom idempotently", async () => {
    const promise1 = openConfirmModal({
      title: "Modal 1",
      description: "First modal",
      actionLabel: "Overwrite 1",
      color: "danger",
    });
    const state1 = editorJotaiStore.get(overwriteConfirmStateAtom);
    expect(state1.active).toBe(true);

    // Opening Modal 2 while Modal 1 is active must settle promise1 to false immediately
    const promise2 = openConfirmModal({
      title: "Modal 2",
      description: "Second modal",
      actionLabel: "Overwrite 2",
      color: "warning",
    });
    const state2 = editorJotaiStore.get(overwriteConfirmStateAtom);
    expect(state2.active).toBe(true);
    if (state2.active) {
      expect(state2.title).toBe("Modal 2");
    }

    const firstResolved = await Promise.race([
      promise1,
      new Promise<"HANG">((resolve) => setTimeout(() => resolve("HANG"), 100)),
    ]);
    expect(firstResolved).toBe(false);

    // Invoking stale callbacks from Modal 1 must NOT close or affect Modal 2
    if (state1.active) {
      state1.onConfirm();
      state1.onClose();
      state1.onReject();
    }
    expect(editorJotaiStore.get(overwriteConfirmStateAtom)).toBe(state2);

    let promise2Settled = false;
    promise2.then(() => {
      promise2Settled = true;
    });
    await Promise.resolve();
    expect(promise2Settled).toBe(false);

    // Confirming Modal 2 resolves promise2 to true and resets atom to inactive
    if (state2.active) {
      state2.onConfirm();
      state2.onClose(); // repeated call must be a no-op
    }
    await expect(promise2).resolves.toBe(true);
    expect(editorJotaiStore.get(overwriteConfirmStateAtom)).toEqual({
      active: false,
    });

    // Direct onReject resets atom to inactive and is idempotent
    const promise3 = openConfirmModal({
      title: "Modal 3",
      description: "Third modal",
      actionLabel: "Overwrite 3",
      color: "danger",
    });
    const state3 = editorJotaiStore.get(overwriteConfirmStateAtom);
    expect(state3.active).toBe(true);
    if (state3.active) {
      state3.onReject();
      state3.onConfirm();
    }
    await expect(promise3).resolves.toBe(false);
    expect(editorJotaiStore.get(overwriteConfirmStateAtom)).toEqual({
      active: false,
    });

    // Even if atom is externally replaced before Modal 4 settles, Modal 4's stale callback must NOT close replacement
    const promise4 = openConfirmModal({
      title: "Modal 4",
      description: "Fourth modal",
      actionLabel: "Overwrite 4",
      color: "warning",
    });
    const state4 = editorJotaiStore.get(overwriteConfirmStateAtom);
    const replacementState = {
      active: true as const,
      title: "External Replacement",
      description: "Other",
      actionLabel: "OK",
      color: "warning" as const,
      onClose: vi.fn(),
      onConfirm: vi.fn(),
      onReject: vi.fn(),
    };
    editorJotaiStore.set(overwriteConfirmStateAtom, replacementState);
    if (state4.active) {
      state4.onClose();
    }
    await expect(promise4).resolves.toBe(false);
    expect(editorJotaiStore.get(overwriteConfirmStateAtom)).toBe(
      replacementState,
    );
  });
});
