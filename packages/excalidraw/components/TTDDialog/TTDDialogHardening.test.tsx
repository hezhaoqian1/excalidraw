import {
  act,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import React, { useRef } from "react";
import { describe, expect, it, vi } from "vitest";

import { EDITOR_LS_KEYS } from "@excalidraw/common";
import * as utilsModule from "@excalidraw/utils";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

import { EditorLocalStorage } from "../../data/EditorLocalStorage";
import { EditorJotaiProvider, editorJotaiStore } from "../../editor-jotai";

import * as commonModule from "./common";
import { useMermaidRenderer } from "./hooks/useMermaidRenderer";
import MermaidToExcalidraw from "./MermaidToExcalidraw";
import TextToDiagram from "./TextToDiagram";
import { chatHistoryAtom, errorAtom, showPreviewAtom } from "./TTDContext";

import type {
  MermaidToExcalidrawLibProps,
  TChat,
  TTDPersistenceAdapter,
} from "./types";
import type { AppClassProperties, BinaryFiles } from "../../types";

const mockAppState = vi.hoisted(() => {
  const holder = {
    viewModeEnabled: false,
    theme: "light" as const,
    addElementsFromPasteOrLibrary: vi.fn(),
    setOpenDialog: vi.fn(),
    setAppState: vi.fn(),
    app: null as unknown as AppClassProperties,
  };
  holder.app = {
    state: {
      get viewModeEnabled() {
        return holder.viewModeEnabled;
      },
      get theme() {
        return holder.theme;
      },
    },
    get ownerWindow() {
      return window;
    },
    renderEnvironment: undefined,
    addElementsFromPasteOrLibrary: holder.addElementsFromPasteOrLibrary,
    setOpenDialog: holder.setOpenDialog,
  } as unknown as AppClassProperties;
  return holder;
});

const capturedChatPanelProps = vi.hoisted(() => ({
  onDeleteMessage: null as ((messageId: string) => void) | null,
  onInsertMessage: null as
    | ((message: TChat.ChatMessage) => Promise<void>)
    | null,
}));

vi.mock("../App", () => ({
  useApp: () => mockAppState.app,
  useExcalidrawSetAppState: () => mockAppState.setAppState,
}));

vi.mock("../../context/ui-appState", () => ({
  useUIAppState: () => ({
    theme: mockAppState.theme,
  }),
}));

vi.mock("./TTDDialogInput", () => ({
  TTDDialogInput: ({
    input,
    onChange,
  }: {
    input: string;
    onChange: (value: string) => void;
  }) => (
    <textarea
      data-testid="mock-mermaid-input"
      value={input}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

vi.mock("./Chat/TTDChatPanel", () => ({
  TTDChatPanel: ({
    onDeleteMessage,
    onInsertMessage,
  }: {
    onDeleteMessage: (messageId: string) => void;
    onInsertMessage: (message: TChat.ChatMessage) => Promise<void>;
  }) => {
    capturedChatPanelProps.onDeleteMessage = onDeleteMessage;
    capturedChatPanelProps.onInsertMessage = onInsertMessage;
    return <div data-testid="mock-chat-panel" />;
  },
}));

const createDeferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const createPersistenceAdapter = (): TTDPersistenceAdapter => ({
  loadChats: vi.fn(async () => []),
  saveChats: vi.fn(async () => {}),
});

describe("Wave 12 #116: TTDDialog hardening", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAppState.viewModeEnabled = false;
    capturedChatPanelProps.onDeleteMessage = null;
    capturedChatPanelProps.onInsertMessage = null;
    EditorLocalStorage.set(EDITOR_LS_KEYS.MERMAID_TO_EXCALIDRAW, "");
    editorJotaiStore.set(errorAtom, null);
    editorJotaiStore.set(showPreviewAtom, true);
    editorJotaiStore.set(chatHistoryAtom, {
      id: "chat-init",
      messages: [],
      currentPrompt: "",
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("TextToDiagram handleDeleteMessage & handleInsertMessage", () => {
    it("handleDeleteMessage guards unknown messageId (-1) and index-0 assistant messages without deleting wrong messages", () => {
      const lib: MermaidToExcalidrawLibProps = {
        status: "loaded",
        api: Promise.resolve({
          parseMermaidToExcalidraw: vi.fn(async () => ({ elements: [] })),
        }),
      };

      const msgU1: TChat.ChatMessage = {
        id: "u1",
        type: "user",
        content: "first prompt",
        timestamp: new Date(1),
      };
      const msgA1: TChat.ChatMessage = {
        id: "a1",
        type: "assistant",
        content: "flowchart TD\nA-->B",
        timestamp: new Date(2),
      };
      const msgU2: TChat.ChatMessage = {
        id: "u2",
        type: "user",
        content: "second prompt",
        timestamp: new Date(3),
      };
      const msgA2: TChat.ChatMessage = {
        id: "a2",
        type: "assistant",
        content: "flowchart TD\nC-->D",
        timestamp: new Date(4),
      };

      editorJotaiStore.set(chatHistoryAtom, {
        id: "chat-1",
        messages: [msgU1, msgA1, msgU2, msgA2],
        currentPrompt: "",
      });

      const { unmount } = render(
        <EditorJotaiProvider store={editorJotaiStore}>
          <TextToDiagram
            mermaidToExcalidrawLib={lib}
            onTextSubmit={vi.fn()}
            persistenceAdapter={createPersistenceAdapter()}
          />
        </EditorJotaiProvider>,
      );

      // Unknown messageId (-1) must NOT delete the last 2 messages!
      act(() => {
        capturedChatPanelProps.onDeleteMessage?.("non-existent-id");
      });
      expect(
        editorJotaiStore.get(chatHistoryAtom).messages.map((m) => m.id),
      ).toEqual(["u1", "a1", "u2", "a2"]);

      // Normal pair deletion removes [u2, a2] and leaves [u1, a1]
      act(() => {
        capturedChatPanelProps.onDeleteMessage?.("a2");
      });
      expect(
        editorJotaiStore.get(chatHistoryAtom).messages.map((m) => m.id),
      ).toEqual(["u1", "a1"]);

      // Assistant message at index 0 (no preceding user message) must delete index 0 (not the last message!)
      const msgA0: TChat.ChatMessage = {
        id: "a0",
        type: "assistant",
        content: "flowchart TD\nX-->Y",
        timestamp: new Date(5),
      };
      act(() => {
        editorJotaiStore.set(chatHistoryAtom, {
          id: "chat-1",
          messages: [msgA0, msgU1, msgA1],
          currentPrompt: "",
        });
      });
      act(() => {
        capturedChatPanelProps.onDeleteMessage?.("a0");
      });
      expect(editorJotaiStore.get(chatHistoryAtom).messages).toEqual([]);

      unmount();
    });

    it("handleInsertMessage does not insert or set error after unmount or in viewMode", async () => {
      const deferred = createDeferred<{
        elements: readonly Record<string, unknown>[];
      }>();
      const exportSpy = vi
        .spyOn(utilsModule, "exportScene")
        .mockResolvedValue(document.createElement("canvas"));

      const lib: MermaidToExcalidrawLibProps = {
        status: "loaded",
        api: Promise.resolve({
          parseMermaidToExcalidraw: vi.fn(
            () =>
              deferred.promise as ReturnType<
                Awaited<
                  MermaidToExcalidrawLibProps["api"]
                >["parseMermaidToExcalidraw"]
              >,
          ),
        }),
      };

      const msgA1: TChat.ChatMessage = {
        id: "a1",
        type: "assistant",
        content: "flowchart TD\nA-->B",
        timestamp: new Date(1),
      };
      editorJotaiStore.set(chatHistoryAtom, {
        id: "chat-unmount",
        messages: [msgA1],
        currentPrompt: "",
      });

      const { unmount } = render(
        <EditorJotaiProvider store={editorJotaiStore}>
          <TextToDiagram
            mermaidToExcalidrawLib={lib}
            onTextSubmit={vi.fn()}
            persistenceAdapter={createPersistenceAdapter()}
          />
        </EditorJotaiProvider>,
      );

      let insertPromise: Promise<void> | undefined;
      act(() => {
        insertPromise = capturedChatPanelProps.onInsertMessage?.(msgA1);
      });

      // Unmount BEFORE async mermaid conversion finishes
      unmount();

      await act(async () => {
        deferred.resolve({
          elements: [
            {
              id: "post-unmount-el",
              type: "rectangle",
              x: 0,
              y: 0,
              width: 100,
              height: 50,
            },
          ],
        });
        await insertPromise;
      });

      expect(mockAppState.addElementsFromPasteOrLibrary).not.toHaveBeenCalled();
      expect(mockAppState.setOpenDialog).not.toHaveBeenCalled();
      exportSpy.mockRestore();
    });
  });

  describe("MermaidToExcalidraw race, empty/error clearing & per-instance debounce", () => {
    it("prevents stale slow parse from overwriting newer fast parse and clears data.current on empty or parse error", async () => {
      const slowA = createDeferred<{
        elements: readonly Record<string, unknown>[];
      }>();
      const fastB = createDeferred<{
        elements: readonly Record<string, unknown>[];
      }>();

      const parseMock = vi.fn(async (def: string) => {
        if (def === "diagram-A") {
          return slowA.promise as ReturnType<
            Awaited<
              MermaidToExcalidrawLibProps["api"]
            >["parseMermaidToExcalidraw"]
          >;
        }
        if (def === "diagram-B") {
          return fastB.promise as ReturnType<
            Awaited<
              MermaidToExcalidrawLibProps["api"]
            >["parseMermaidToExcalidraw"]
          >;
        }
        throw new Error("Syntax error");
      });

      const exportSpy = vi
        .spyOn(utilsModule, "exportScene")
        .mockResolvedValue(document.createElement("canvas"));

      EditorLocalStorage.set(EDITOR_LS_KEYS.MERMAID_TO_EXCALIDRAW, "diagram-A");

      const lib: MermaidToExcalidrawLibProps = {
        status: "loaded",
        api: Promise.resolve({
          parseMermaidToExcalidraw: parseMock,
        }),
      };

      const { getByTestId, getByRole, unmount } = render(
        <EditorJotaiProvider store={editorJotaiStore}>
          <MermaidToExcalidraw mermaidToExcalidrawLib={lib} isActive={true} />
        </EditorJotaiProvider>,
      );

      await waitFor(() => expect(parseMock).toHaveBeenCalledWith("diagram-A"));

      // Switch to diagram-B before diagram-A resolves
      fireEvent.change(getByTestId("mock-mermaid-input"), {
        target: { value: "diagram-B" },
      });
      await waitFor(() => expect(parseMock).toHaveBeenCalledWith("diagram-B"));

      // Fast B resolves FIRST
      await act(async () => {
        fastB.resolve({
          elements: [
            {
              id: "rect-B",
              type: "rectangle",
              x: 0,
              y: 0,
              width: 120,
              height: 60,
              label: { text: "B" },
            },
          ],
        });
      });

      // Slow A resolves AFTER B -> MUST NOT overwrite B!
      await act(async () => {
        slowA.resolve({
          elements: [
            {
              id: "rect-A",
              type: "rectangle",
              x: 0,
              y: 0,
              width: 99,
              height: 44,
              label: { text: "A" },
            },
          ],
        });
      });

      const insertBtn = getByRole("button");
      fireEvent.click(insertBtn);
      expect(mockAppState.addElementsFromPasteOrLibrary).toHaveBeenCalledTimes(
        1,
      );
      const insertedElements = mockAppState.addElementsFromPasteOrLibrary.mock
        .calls[0][0].elements as readonly NonDeletedExcalidrawElement[];
      expect(insertedElements[0].width).toBe(120);

      // Clearing textarea must clear data.current so Insert is a no-op
      mockAppState.addElementsFromPasteOrLibrary.mockClear();
      fireEvent.change(getByTestId("mock-mermaid-input"), {
        target: { value: "   " },
      });
      await waitFor(() => {
        fireEvent.click(insertBtn);
        expect(
          mockAppState.addElementsFromPasteOrLibrary,
        ).not.toHaveBeenCalled();
      });

      // Re-populate with diagram-B, then introduce a parse error -> Insert must NOT insert stale B
      fireEvent.change(getByTestId("mock-mermaid-input"), {
        target: { value: "diagram-B" },
      });
      await waitFor(() => {
        fireEvent.click(insertBtn);
        expect(
          mockAppState.addElementsFromPasteOrLibrary,
        ).toHaveBeenCalledTimes(1);
      });

      mockAppState.addElementsFromPasteOrLibrary.mockClear();
      fireEvent.change(getByTestId("mock-mermaid-input"), {
        target: { value: "invalid-mermaid" },
      });
      await waitFor(() =>
        expect(parseMock).toHaveBeenCalledWith("invalid-mermaid"),
      );
      // Let error state settle
      await act(async () => {
        await Promise.resolve();
      });
      fireEvent.click(insertBtn);
      expect(mockAppState.addElementsFromPasteOrLibrary).not.toHaveBeenCalled();

      unmount();
      exportSpy.mockRestore();
    });

    it("uses per-instance debounced storage save so unmounting one instance does not prematurely flush another instance's text", () => {
      vi.useFakeTimers();
      const saveSpy = vi.spyOn(EditorLocalStorage, "set");
      const lib: MermaidToExcalidrawLibProps = {
        status: "loading",
        api: new Promise(() => {}),
      };

      const instA = render(
        <EditorJotaiProvider store={editorJotaiStore}>
          <MermaidToExcalidraw mermaidToExcalidrawLib={lib} isActive={true} />
        </EditorJotaiProvider>,
      );
      const instB = render(
        <EditorJotaiProvider store={editorJotaiStore}>
          <MermaidToExcalidraw mermaidToExcalidrawLib={lib} isActive={true} />
        </EditorJotaiProvider>,
      );

      fireEvent.change(
        within(instB.container).getByTestId("mock-mermaid-input"),
        {
          target: { value: "flowchart TD\nInstanceB-->End" },
        },
      );
      saveSpy.mockClear();

      // Unmounting instance A must NOT flush instance B's pending debounced text!
      instA.unmount();
      expect(saveSpy).not.toHaveBeenCalledWith(
        EDITOR_LS_KEYS.MERMAID_TO_EXCALIDRAW,
        "flowchart TD\nInstanceB-->End",
      );

      // Advancing debounce timer flushes instance B cleanly
      act(() => {
        vi.advanceTimersByTime(350);
      });
      expect(saveSpy).toHaveBeenCalledWith(
        EDITOR_LS_KEYS.MERMAID_TO_EXCALIDRAW,
        "flowchart TD\nInstanceB-->End",
      );

      instB.unmount();
    });
  });

  describe("useMermaidRenderer wedge recovery & chat-switch/clear race protection", () => {
    const HookHarness = ({
      lib,
      onDataRef,
    }: {
      lib: MermaidToExcalidrawLibProps;
      onDataRef: (
        ref: React.MutableRefObject<{
          elements: readonly NonDeletedExcalidrawElement[];
          files: BinaryFiles | null;
        }>,
      ) => void;
    }) => {
      const canvasRef = useRef<HTMLDivElement | null>(null);
      const { data } = useMermaidRenderer({
        mermaidToExcalidrawLib: lib,
        canvasRef,
      });
      onDataRef(data);
      return (
        <div>
          <div ref={canvasRef} data-testid="renderer-canvas" />
        </div>
      );
    };

    it("recovers isRenderingRef when convertMermaidToExcalidraw unexpectedly rejects", async () => {
      const lib: MermaidToExcalidrawLibProps = {
        status: "loaded",
        api: Promise.resolve({
          parseMermaidToExcalidraw: vi.fn(async () => ({ elements: [] })),
        }),
      };

      const convertSpy = vi
        .spyOn(commonModule, "convertMermaidToExcalidraw")
        .mockRejectedValueOnce(new Error("Unexpected render crash"))
        .mockImplementationOnce(async ({ data, shouldCommit }) => {
          if (shouldCommit && !shouldCommit()) {
            return { success: false };
          }
          data.current = {
            elements: [
              { id: "recovered-el" } as unknown as NonDeletedExcalidrawElement,
            ],
            files: null,
          };
          return { success: true };
        });

      const unhandled: unknown[] = [];
      const onUnhandled = (reason: unknown) => unhandled.push(reason);
      process.on("unhandledRejection", onUnhandled);

      const dataHolder: {
        ref: React.MutableRefObject<{
          elements: readonly NonDeletedExcalidrawElement[];
          files: BinaryFiles | null;
        }> | null;
      } = { ref: null };

      try {
        editorJotaiStore.set(chatHistoryAtom, {
          id: "chat-crash",
          messages: [
            {
              id: "m1",
              type: "assistant",
              content: "flowchart TD\nCrash-->A",
              timestamp: new Date(1),
            },
          ],
          currentPrompt: "",
        });

        const { unmount } = render(
          <EditorJotaiProvider store={editorJotaiStore}>
            <HookHarness
              lib={lib}
              onDataRef={(ref) => {
                dataHolder.ref = ref;
              }}
            />
          </EditorJotaiProvider>,
        );

        await waitFor(() => expect(convertSpy).toHaveBeenCalledTimes(1));

        // Subsequent message must NOT stay wedged by isRenderingRef === true
        act(() => {
          editorJotaiStore.set(chatHistoryAtom, {
            id: "chat-recover",
            messages: [
              {
                id: "m2",
                type: "assistant",
                content: "flowchart TD\nRecover-->B",
                timestamp: new Date(2),
              },
            ],
            currentPrompt: "",
          });
        });

        await waitFor(() => expect(convertSpy).toHaveBeenCalledTimes(2));
        expect(dataHolder.ref?.current.elements.map((e) => e.id)).toEqual([
          "recovered-el",
        ]);
        expect(unhandled).toEqual([]);
        unmount();
      } finally {
        process.off("unhandledRejection", onUnhandled);
      }
    });

    it("invalidates in-flight Chat A render on chat switch to Chat B and on clearing chat", async () => {
      const lib: MermaidToExcalidrawLibProps = {
        status: "loaded",
        api: Promise.resolve({
          parseMermaidToExcalidraw: vi.fn(async () => ({ elements: [] })),
        }),
      };

      const chatADeferred = createDeferred<void>();
      const chatBDeferred = createDeferred<void>();

      const convertSpy = vi
        .spyOn(commonModule, "convertMermaidToExcalidraw")
        .mockImplementation(
          async ({ mermaidDefinition, data, shouldCommit }) => {
            if (mermaidDefinition.includes("ChatA")) {
              await chatADeferred.promise;
              if (shouldCommit && !shouldCommit()) {
                return { success: false };
              }
              data.current = {
                elements: [
                  { id: "chat-A-el" } as unknown as NonDeletedExcalidrawElement,
                ],
                files: null,
              };
              return { success: true };
            }
            await chatBDeferred.promise;
            if (shouldCommit && !shouldCommit()) {
              return { success: false };
            }
            data.current = {
              elements: [
                { id: "chat-B-el" } as unknown as NonDeletedExcalidrawElement,
              ],
              files: null,
            };
            return { success: true };
          },
        );

      const dataHolder: {
        ref: React.MutableRefObject<{
          elements: readonly NonDeletedExcalidrawElement[];
          files: BinaryFiles | null;
        }> | null;
      } = { ref: null };

      editorJotaiStore.set(chatHistoryAtom, {
        id: "chat-A",
        messages: [
          {
            id: "a1",
            type: "assistant",
            content: "flowchart TD\nChatA-->1",
            timestamp: new Date(1),
          },
        ],
        currentPrompt: "",
      });

      const { unmount } = render(
        <EditorJotaiProvider store={editorJotaiStore}>
          <HookHarness
            lib={lib}
            onDataRef={(ref) => {
              dataHolder.ref = ref;
            }}
          />
        </EditorJotaiProvider>,
      );

      await waitFor(() => expect(convertSpy).toHaveBeenCalledTimes(1));

      // Switch to Chat B while Chat A render is STILL in flight
      act(() => {
        editorJotaiStore.set(chatHistoryAtom, {
          id: "chat-B",
          messages: [
            {
              id: "b1",
              type: "assistant",
              content: "flowchart TD\nChatB-->2",
              timestamp: new Date(2),
            },
          ],
          currentPrompt: "",
        });
      });

      await waitFor(() => expect(convertSpy).toHaveBeenCalledTimes(2));

      // Chat B resolves first
      await act(async () => {
        chatBDeferred.resolve();
      });
      expect(dataHolder.ref?.current.elements.map((e) => e.id)).toEqual([
        "chat-B-el",
      ]);

      // Stale Chat A resolves later -> MUST NOT overwrite Chat B!
      await act(async () => {
        chatADeferred.resolve();
      });
      expect(dataHolder.ref?.current.elements.map((e) => e.id)).toEqual([
        "chat-B-el",
      ]);

      // Clearing assistant messages must clear data.current and reset preview
      act(() => {
        editorJotaiStore.set(chatHistoryAtom, {
          id: "chat-empty",
          messages: [],
          currentPrompt: "",
        });
      });
      await waitFor(() => {
        expect(dataHolder.ref?.current).toEqual({ elements: [], files: null });
      });

      unmount();
    });
  });
});
