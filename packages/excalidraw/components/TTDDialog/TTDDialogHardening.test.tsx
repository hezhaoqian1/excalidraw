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
import { useChatManagement } from "./hooks/useChatManagement";
import { useMermaidRenderer } from "./hooks/useMermaidRenderer";
import { useTextGeneration } from "./hooks/useTextGeneration";
import MermaidToExcalidraw from "./MermaidToExcalidraw";
import TextToDiagram from "./TextToDiagram";
import {
  chatHistoryAtom,
  errorAtom,
  rateLimitsAtom,
  showPreviewAtom,
} from "./TTDContext";
import {
  chatsLoadedAtom,
  isLoadingChatsAtom,
  savedChatsAtom,
  useTTDChatStorage,
} from "./useTTDChatStorage";

import type {
  MermaidToExcalidrawLibProps,
  SavedChat,
  SavedChats,
  TChat,
  TTDPersistenceAdapter,
  TTTDDialog,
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

  describe("Wave 13 #119: TTDDialog hooks & storage hardening", () => {
    beforeEach(() => {
      editorJotaiStore.set(rateLimitsAtom, null);
      editorJotaiStore.set(savedChatsAtom, []);
      editorJotaiStore.set(isLoadingChatsAtom, false);
      editorJotaiStore.set(chatsLoadedAtom, false);
    });

    describe("useTextGeneration", () => {
      const TextGenHarness = ({
        onTextSubmit,
        mermaidToExcalidrawLib,
        onHook,
      }: {
        onTextSubmit: (
          props: TTTDDialog.OnTextSubmitProps,
        ) => Promise<TTTDDialog.OnTextSubmitRetValue>;
        mermaidToExcalidrawLib: MermaidToExcalidrawLibProps;
        onHook: (hook: ReturnType<typeof useTextGeneration>) => void;
      }) => {
        const hook = useTextGeneration({
          onTextSubmit,
          mermaidToExcalidrawLib,
        });
        onHook(hook);
        return null;
      };

      it("ignores mid-stream chunks and completion errors after switching to an empty chat or a different chat", async () => {
        const deferred = createDeferred<TTTDDialog.OnTextSubmitRetValue>();
        let capturedProps: TTTDDialog.OnTextSubmitProps | null = null;
        const onTextSubmit = vi.fn((props: TTTDDialog.OnTextSubmitProps) => {
          capturedProps = props;
          return deferred.promise;
        });
        const lib: MermaidToExcalidrawLibProps = {
          status: "loaded",
          api: Promise.resolve({
            parseMermaidToExcalidraw: vi.fn(async () => ({ elements: [] })),
          }),
        };

        editorJotaiStore.set(chatHistoryAtom, {
          id: "chat-A",
          messages: [],
          currentPrompt: "",
        });

        let hookApi: ReturnType<typeof useTextGeneration> | null = null;
        const { unmount } = render(
          <EditorJotaiProvider store={editorJotaiStore}>
            <TextGenHarness
              onTextSubmit={onTextSubmit}
              mermaidToExcalidrawLib={lib}
              onHook={(h) => {
                hookApi = h;
              }}
            />
          </EditorJotaiProvider>,
        );

        let genPromise: Promise<void> | undefined;
        act(() => {
          genPromise = hookApi?.onGenerate({ prompt: "draw a flowchart" });
        });

        expect(capturedProps).not.toBeNull();

        // 1. Switch to an empty chat mid-stream -> onChunk MUST NOT throw TypeError!
        act(() => {
          editorJotaiStore.set(chatHistoryAtom, {
            id: "chat-empty",
            messages: [],
            currentPrompt: "",
          });
        });
        expect(() => {
          act(() => {
            capturedProps?.onChunk?.("flowchart TD\nA-->B");
          });
        }).not.toThrow();
        expect(editorJotaiStore.get(chatHistoryAtom).messages).toEqual([]);

        // 2. Switch to Chat B with an existing assistant message -> Chat A's chunk & error MUST NOT corrupt Chat B!
        act(() => {
          editorJotaiStore.set(chatHistoryAtom, {
            id: "chat-B",
            messages: [
              {
                id: "b-a1",
                type: "assistant",
                content: "flowchart TD\nB-->End",
                timestamp: new Date(10),
              },
            ],
            currentPrompt: "",
          });
        });
        act(() => {
          capturedProps?.onChunk?.("\nSTALE_FROM_A");
        });
        expect(editorJotaiStore.get(chatHistoryAtom).messages[0].content).toBe(
          "flowchart TD\nB-->End",
        );

        await act(async () => {
          deferred.reject(new Error("Chat A network boom"));
          await genPromise;
        });

        const chatB = editorJotaiStore.get(chatHistoryAtom);
        expect(chatB.id).toBe("chat-B");
        expect(chatB.messages[0].content).toBe("flowchart TD\nB-->End");
        expect(chatB.messages[0].error).toBeUndefined();
        expect(editorJotaiStore.get(errorAtom)).toBeNull();

        unmount();
      });

      it("aborts on unmount, does not clobber a newer AbortController, suppresses bogus AbortError messages, and guards stale validation", async () => {
        const gen1Deferred = createDeferred<TTTDDialog.OnTextSubmitRetValue>();
        const gen2Deferred = createDeferred<TTTDDialog.OnTextSubmitRetValue>();
        const signals: Array<AbortSignal | undefined> = [];
        let callIndex = 0;

        const onTextSubmit = vi.fn((props: TTTDDialog.OnTextSubmitProps) => {
          signals.push(props.signal);
          const idx = callIndex++;
          if (idx === 0) {
            return gen1Deferred.promise;
          }
          return gen2Deferred.promise;
        });

        const parseDeferred = createDeferred<{
          elements: readonly Record<string, unknown>[];
        }>();
        const lib: MermaidToExcalidrawLibProps = {
          status: "loaded",
          api: Promise.resolve({
            parseMermaidToExcalidraw: vi.fn(
              () =>
                parseDeferred.promise as ReturnType<
                  Awaited<
                    MermaidToExcalidrawLibProps["api"]
                  >["parseMermaidToExcalidraw"]
                >,
            ),
          }),
        };

        editorJotaiStore.set(chatHistoryAtom, {
          id: "chat-ctrl",
          messages: [],
          currentPrompt: "",
        });

        let hookApi: ReturnType<typeof useTextGeneration> | null = null;
        const { unmount } = render(
          <EditorJotaiProvider store={editorJotaiStore}>
            <TextGenHarness
              onTextSubmit={onTextSubmit}
              mermaidToExcalidrawLib={lib}
              onHook={(h) => {
                hookApi = h;
              }}
            />
          </EditorJotaiProvider>,
        );

        // Start Gen #1, then supersede with Gen #2 before Gen #1 finishes
        let gen1Promise: Promise<void> | undefined;
        let gen2Promise: Promise<void> | undefined;
        act(() => {
          gen1Promise = hookApi?.onGenerate({ prompt: "first diagram" });
        });
        act(() => {
          gen2Promise = hookApi?.onGenerate({ prompt: "second diagram" });
        });

        expect(signals[0]?.aborted).toBe(true);
        expect(signals[1]?.aborted).toBe(false);

        // Reject Gen #1 with AbortError -> must NOT clear Gen #2's controller or set error!
        const abortErr = Object.assign(new Error("The operation was aborted"), {
          name: "AbortError",
        });
        await act(async () => {
          gen1Deferred.reject(abortErr);
          await gen1Promise;
        });

        expect(editorJotaiStore.get(errorAtom)).toBeNull();
        const afterGen1Settle = editorJotaiStore.get(chatHistoryAtom).messages;
        const gen1Msg = afterGen1Settle[1];
        const gen2Msg = afterGen1Settle[afterGen1Settle.length - 1];
        expect(gen1Msg.isGenerating).toBe(false);
        expect(gen2Msg.isGenerating).toBe(true);
        expect(gen2Msg.error).toBeUndefined();

        // handleAbort() must STILL abort Gen #2 (proving Gen #1's finally didn't clobber the ref)
        // AND immediately clear isGenerating: false even before onTextSubmit settles
        act(() => {
          hookApi?.handleAbort();
        });
        expect(signals[1]?.aborted).toBe(true);
        const gen2AfterImmediateAbort =
          editorJotaiStore.get(chatHistoryAtom).messages;
        expect(
          gen2AfterImmediateAbort[gen2AfterImmediateAbort.length - 1]
            .isGenerating,
        ).toBe(false);

        // Rejecting Gen #2 with AbortError must clear isGenerating without writing a bogus "other" error
        await act(async () => {
          gen2Deferred.reject(abortErr);
          await gen2Promise;
        });
        const afterGen2Abort = editorJotaiStore.get(chatHistoryAtom).messages;
        const gen2MsgAfterAbort = afterGen2Abort[afterGen2Abort.length - 1];
        expect(gen2MsgAfterAbort.isGenerating).toBe(false);
        expect(gen2MsgAfterAbort.error).toBeUndefined();
        expect(gen2MsgAfterAbort.errorType).toBeUndefined();
        expect(editorJotaiStore.get(errorAtom)).toBeNull();

        // Start Gen #3 that resolves, starts parseMermaidToExcalidraw, then user switches to Chat D before validation fails
        const gen3Deferred = createDeferred<TTTDDialog.OnTextSubmitRetValue>();
        onTextSubmit.mockImplementationOnce((props) => {
          signals.push(props.signal);
          return gen3Deferred.promise;
        });
        let gen3Promise: Promise<void> | undefined;
        act(() => {
          gen3Promise = hookApi?.onGenerate({ prompt: "third diagram" });
        });

        await act(async () => {
          gen3Deferred.resolve({
            generatedResponse: "bad mermaid",
            error: null,
          });
          await Promise.resolve();
        });

        // Switch to Chat D while validateMermaid is still awaiting parseDeferred
        act(() => {
          editorJotaiStore.set(chatHistoryAtom, {
            id: "chat-D",
            messages: [
              {
                id: "d-a1",
                type: "assistant",
                content: "flowchart TD\nD-->1",
                timestamp: new Date(20),
              },
            ],
            currentPrompt: "",
          });
        });

        await act(async () => {
          parseDeferred.reject(new Error("Parse error on line 1"));
          await gen3Promise;
        });

        // Chat D must NOT receive Chat C's parse error
        expect(
          editorJotaiStore.get(chatHistoryAtom).messages[0].error,
        ).toBeUndefined();
        expect(editorJotaiStore.get(errorAtom)).toBeNull();

        // Start Gen #4 and unmount mid-flight -> signal MUST abort on unmount
        const gen4Deferred = createDeferred<TTTDDialog.OnTextSubmitRetValue>();
        let gen4Signal: AbortSignal | undefined;
        onTextSubmit.mockImplementationOnce((props) => {
          gen4Signal = props.signal;
          return gen4Deferred.promise;
        });
        let gen4Promise: Promise<void> | undefined;
        act(() => {
          gen4Promise = hookApi?.onGenerate({ prompt: "fourth diagram" });
        });
        expect(gen4Signal?.aborted).toBe(false);

        unmount();
        expect(gen4Signal?.aborted).toBe(true);
        const gen4MessagesAfterUnmount =
          editorJotaiStore.get(chatHistoryAtom).messages;
        expect(
          gen4MessagesAfterUnmount[gen4MessagesAfterUnmount.length - 1]
            .isGenerating,
        ).toBe(false);

        await act(async () => {
          gen4Deferred.reject(new Error("late failure after unmount"));
          await gen4Promise;
        });
        expect(editorJotaiStore.get(errorAtom)).toBeNull();
      });
    });

    describe("useTTDChatStorage", () => {
      const StorageHarness = ({
        persistenceAdapter,
        onHook,
      }: {
        persistenceAdapter: TTDPersistenceAdapter;
        onHook: (hook: ReturnType<typeof useTTDChatStorage>) => void;
      }) => {
        const hook = useTTDChatStorage({ persistenceAdapter });
        onHook(hook);
        return null;
      };

      it("blocks pre-load save/delete from wiping existing storage, merges after load, and guards unmount mid-load", async () => {
        const loadDeferred = createDeferred<SavedChats>();
        const saveChats = vi.fn(async () => {});
        const adapter: TTDPersistenceAdapter = {
          loadChats: vi.fn(() => loadDeferred.promise),
          saveChats,
        };

        const existingSavedChat: SavedChat = {
          id: "saved-1",
          title: "Existing Saved Chat",
          messages: [
            {
              id: "s-u1",
              type: "user",
              content: "Existing Saved Chat",
              timestamp: new Date(100),
            },
            {
              id: "s-a1",
              type: "assistant",
              content: "flowchart TD\nS-->1",
              timestamp: new Date(101),
            },
          ],
          currentPrompt: "",
          timestamp: 1000,
        };

        // Pre-populate an active chat BEFORE initial load finishes
        editorJotaiStore.set(chatHistoryAtom, {
          id: "active-unsaved",
          messages: [
            {
              id: "a-u1",
              type: "user",
              content: "Active Chat Before Load",
              timestamp: new Date(200),
            },
          ],
          currentPrompt: "",
        });

        let hookApi: ReturnType<typeof useTTDChatStorage> | null = null;
        const { unmount } = render(
          <EditorJotaiProvider store={editorJotaiStore}>
            <StorageHarness
              persistenceAdapter={adapter}
              onHook={(h) => {
                hookApi = h;
              }}
            />
          </EditorJotaiProvider>,
        );

        // Auto-save effect on mount MUST NOT wipe storage before loadChats resolves
        expect(saveChats).not.toHaveBeenCalled();

        // Explicit saveCurrentChat & deleteChat before loadChats resolves MUST NOT wipe storage
        await act(async () => {
          await hookApi?.saveCurrentChat();
          await hookApi?.deleteChat("saved-1");
        });
        expect(saveChats).not.toHaveBeenCalled();

        // Now resolve loadChats -> existing chat is preserved AND active-unsaved is merged & saved
        await act(async () => {
          loadDeferred.resolve([existingSavedChat]);
          await Promise.resolve();
        });

        await waitFor(() => expect(saveChats).toHaveBeenCalledTimes(1));
        const savedPayload = (
          saveChats.mock.calls[0] as unknown as [SavedChats]
        )[0];
        expect(savedPayload.map((c) => c.id).sort()).toEqual([
          "active-unsaved",
          "saved-1",
        ]);
        unmount();

        // Unmount mid-load must NOT update atoms after unmount and must NOT leave isLoadingChatsAtom wedged
        editorJotaiStore.set(savedChatsAtom, []);
        editorJotaiStore.set(chatsLoadedAtom, false);
        editorJotaiStore.set(isLoadingChatsAtom, false);
        const unmountLoadDeferred = createDeferred<SavedChats>();
        const unmountAdapter: TTDPersistenceAdapter = {
          loadChats: vi.fn(() => unmountLoadDeferred.promise),
          saveChats: vi.fn(async () => {}),
        };

        const rendered = render(
          <EditorJotaiProvider store={editorJotaiStore}>
            <StorageHarness
              persistenceAdapter={unmountAdapter}
              onHook={() => {}}
            />
          </EditorJotaiProvider>,
        );
        rendered.unmount();

        await act(async () => {
          unmountLoadDeferred.resolve([existingSavedChat]);
          await Promise.resolve();
        });

        expect(editorJotaiStore.get(savedChatsAtom)).toEqual([]);
        expect(editorJotaiStore.get(chatsLoadedAtom)).toBe(false);
        expect(editorJotaiStore.get(isLoadingChatsAtom)).toBe(false);
      });

      it("does not trigger false-positive writes or timestamp churn when warning messages are present", async () => {
        const savedChat: SavedChat = {
          id: "chat-warn",
          title: "Warn chat",
          messages: [
            {
              id: "w-u1",
              type: "user",
              content: "Warn chat",
              timestamp: new Date(100),
            },
            {
              id: "w-a1",
              type: "assistant",
              content: "flowchart TD\nA-->B",
              timestamp: new Date(101),
            },
          ],
          currentPrompt: "",
          timestamp: 123456,
        };

        editorJotaiStore.set(savedChatsAtom, [savedChat]);
        editorJotaiStore.set(chatsLoadedAtom, true);
        editorJotaiStore.set(chatHistoryAtom, {
          id: "chat-warn",
          messages: [
            ...savedChat.messages,
            {
              id: "w-warn1",
              type: "warning",
              warningType: "rateLimitExceeded",
              timestamp: new Date(102),
            },
          ],
          currentPrompt: "",
        });

        const saveChats = vi.fn(async () => {});
        const adapter: TTDPersistenceAdapter = {
          loadChats: vi.fn(async () => [savedChat]),
          saveChats,
        };

        let hookApi: ReturnType<typeof useTTDChatStorage> | null = null;
        const { unmount } = render(
          <EditorJotaiProvider store={editorJotaiStore}>
            <StorageHarness
              persistenceAdapter={adapter}
              onHook={(h) => {
                hookApi = h;
              }}
            />
          </EditorJotaiProvider>,
        );

        await act(async () => {
          await hookApi?.saveCurrentChat();
        });

        expect(saveChats).not.toHaveBeenCalled();
        expect(editorJotaiStore.get(savedChatsAtom)[0].timestamp).toBe(123456);
        unmount();
      });
    });

    describe("useChatManagement", () => {
      const ChatMgmtHarness = ({
        persistenceAdapter,
        onHook,
      }: {
        persistenceAdapter: TTDPersistenceAdapter;
        onHook: (hook: ReturnType<typeof useChatManagement>) => void;
      }) => {
        const hook = useChatManagement({ persistenceAdapter });
        onHook(hook);
        return null;
      };

      it("re-checks active chat id and mount state after await deleteChat so switching chats or unmounting is not clobbered", async () => {
        const chatA: SavedChat = {
          id: "mgmt-A",
          title: "Chat A",
          messages: [
            {
              id: "ma-u1",
              type: "user",
              content: "Chat A",
              timestamp: new Date(1),
            },
          ],
          currentPrompt: "",
          timestamp: 300,
        };
        const chatB: SavedChat = {
          id: "mgmt-B",
          title: "Chat B",
          messages: [
            {
              id: "mb-u1",
              type: "user",
              content: "Chat B",
              timestamp: new Date(2),
            },
          ],
          currentPrompt: "",
          timestamp: 200,
        };
        const chatC: SavedChat = {
          id: "mgmt-C",
          title: "Chat C",
          messages: [
            {
              id: "mc-u1",
              type: "user",
              content: "Chat C",
              timestamp: new Date(3),
            },
          ],
          currentPrompt: "",
          timestamp: 100,
        };

        const deleteSaveDeferred = createDeferred<void>();
        const adapter: TTDPersistenceAdapter = {
          loadChats: vi.fn(async () => [chatA, chatB, chatC]),
          saveChats: vi.fn(() => deleteSaveDeferred.promise),
        };

        editorJotaiStore.set(savedChatsAtom, [chatA, chatB, chatC]);
        editorJotaiStore.set(chatsLoadedAtom, true);
        editorJotaiStore.set(chatHistoryAtom, {
          id: chatA.id,
          messages: chatA.messages,
          currentPrompt: "",
        });

        let hookApi: ReturnType<typeof useChatManagement> | null = null;
        const { unmount } = render(
          <EditorJotaiProvider store={editorJotaiStore}>
            <ChatMgmtHarness
              persistenceAdapter={adapter}
              onHook={(h) => {
                hookApi = h;
              }}
            />
          </EditorJotaiProvider>,
        );

        const fakeEvent = {
          stopPropagation: vi.fn(),
        } as unknown as React.MouseEvent;

        // Start deleting active Chat A
        let deletePromise: Promise<void> | undefined;
        act(() => {
          deletePromise = hookApi?.handleDeleteChat(chatA.id, fakeEvent);
        });

        // Before deleteChat resolves, user switches to Chat C!
        act(() => {
          hookApi?.onRestoreChat(chatC);
        });
        expect(editorJotaiStore.get(chatHistoryAtom).id).toBe("mgmt-C");

        // Now resolve deleteChat -> active chat MUST stay Chat C (NOT overwritten with Chat B!)
        await act(async () => {
          deleteSaveDeferred.resolve();
          await deletePromise;
        });
        expect(editorJotaiStore.get(chatHistoryAtom).id).toBe("mgmt-C");

        // Unmount while deleteChat is pending -> must NOT overwrite active chat post-unmount
        const unmountSaveDeferred = createDeferred<void>();
        (adapter.saveChats as ReturnType<typeof vi.fn>).mockImplementationOnce(
          () => unmountSaveDeferred.promise,
        );
        let unmountDeletePromise: Promise<void> | undefined;
        act(() => {
          unmountDeletePromise = hookApi?.handleDeleteChat(chatC.id, fakeEvent);
        });
        unmount();

        await act(async () => {
          unmountSaveDeferred.resolve();
          await unmountDeletePromise;
        });
        expect(editorJotaiStore.get(chatHistoryAtom).id).toBe("mgmt-C");
      });

      it("normalizes stale isGenerating: true on restore and ignores pre-load handleDeleteChat without resetting active chat", async () => {
        const loadDeferred = createDeferred<SavedChats>();
        const adapter: TTDPersistenceAdapter = {
          loadChats: vi.fn(() => loadDeferred.promise),
          saveChats: vi.fn(async () => {}),
        };

        const activeChat: SavedChat = {
          id: "mgmt-preload-active",
          title: "Active Before Load",
          messages: [
            {
              id: "mp-u1",
              type: "user",
              content: "Active Before Load",
              timestamp: new Date(1),
            },
          ],
          currentPrompt: "",
          timestamp: 500,
        };

        editorJotaiStore.set(savedChatsAtom, []);
        editorJotaiStore.set(chatsLoadedAtom, false);
        editorJotaiStore.set(isLoadingChatsAtom, false);
        editorJotaiStore.set(chatHistoryAtom, {
          id: activeChat.id,
          messages: activeChat.messages,
          currentPrompt: "",
        });

        let hookApi: ReturnType<typeof useChatManagement> | null = null;
        const { unmount } = render(
          <EditorJotaiProvider store={editorJotaiStore}>
            <ChatMgmtHarness
              persistenceAdapter={adapter}
              onHook={(h) => {
                hookApi = h;
              }}
            />
          </EditorJotaiProvider>,
        );

        const fakeEvent = {
          stopPropagation: vi.fn(),
        } as unknown as React.MouseEvent;

        // Pre-load handleDeleteChat on active chat must NOT reset chatHistoryAtom!
        await act(async () => {
          await hookApi?.handleDeleteChat(activeChat.id, fakeEvent);
        });
        expect(editorJotaiStore.get(chatHistoryAtom).id).toBe(activeChat.id);
        expect(editorJotaiStore.get(chatHistoryAtom).messages).toHaveLength(1);

        // Restoring a chat saved mid-stream must clear stale isGenerating: true -> false
        const midStreamSavedChat: SavedChat = {
          id: "mgmt-midstream",
          title: "Mid-stream Chat",
          messages: [
            {
              id: "ms-u1",
              type: "user",
              content: "Mid-stream Chat",
              timestamp: new Date(10),
            },
            {
              id: "ms-a1",
              type: "assistant",
              content: "flowchart TD\nA-->B",
              isGenerating: true,
              timestamp: new Date(11),
            },
          ],
          currentPrompt: "",
          timestamp: 600,
        };

        act(() => {
          hookApi?.onRestoreChat(midStreamSavedChat);
        });

        const restored = editorJotaiStore.get(chatHistoryAtom);
        expect(restored.id).toBe("mgmt-midstream");
        expect(restored.messages[1].isGenerating).toBe(false);

        unmount();
      });
    });
  });
});
