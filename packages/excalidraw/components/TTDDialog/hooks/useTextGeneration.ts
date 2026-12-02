import { useCallback, useEffect, useRef, useState } from "react";
import { isFiniteNumber } from "@excalidraw/math";

import { useAtom, useStore } from "../../../editor-jotai";

import { trackEvent } from "../../../analytics";
import { t } from "../../../i18n";

import { errorAtom, rateLimitsAtom, chatHistoryAtom } from "../TTDContext";

import {
  addMessages,
  getLastAssistantMessage,
  getMessagesForLLM,
} from "../utils/chat";
import { isModuleLoadError } from "../utils/mermaidError";

import type {
  LLMMessage,
  MermaidToExcalidrawLibProps,
  TChat,
  TTTDDialog,
} from "../types";

const MIN_PROMPT_LENGTH = 3;
const MAX_PROMPT_LENGTH = 10000;

type PendingValidation = {
  chatId: string;
  messageId: string;
  mermaidDefinition: string;
};

type ActiveGeneration = {
  abortController: AbortController;
  chatId: string;
  messageId: string;
};

const getErrorName = (error: unknown): string | undefined => {
  if (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    typeof error.name === "string"
  ) {
    return error.name;
  }
  return undefined;
};

const getErrorMessage = (error: unknown): string | undefined => {
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string" &&
    error.message.length > 0
  ) {
    return error.message;
  }
  return undefined;
};

const updateTargetAssistantMessage = (
  chatHistory: TChat.ChatHistory,
  targetChatId: string,
  assistantMessageId: string | null,
  updater: (message: TChat.ChatMessage) => Partial<TChat.ChatMessage>,
): TChat.ChatHistory => {
  if (chatHistory.id !== targetChatId || !assistantMessageId) {
    return chatHistory;
  }
  const targetIndex = chatHistory.messages.findIndex(
    (msg) => msg.id === assistantMessageId && msg.type === "assistant",
  );
  if (targetIndex === -1) {
    return chatHistory;
  }
  const targetMessage = chatHistory.messages[targetIndex];
  const updatedMessages = chatHistory.messages.slice();
  updatedMessages[targetIndex] = {
    ...targetMessage,
    ...updater(targetMessage),
  };
  return {
    ...chatHistory,
    messages: updatedMessages,
  };
};

export const useTextGeneration = ({
  onTextSubmit,
  mermaidToExcalidrawLib,
}: {
  onTextSubmit: (
    props: TTTDDialog.OnTextSubmitProps,
  ) => Promise<TTTDDialog.OnTextSubmitRetValue>;
  mermaidToExcalidrawLib: MermaidToExcalidrawLibProps;
}) => {
  const store = useStore();
  const [, setError] = useAtom(errorAtom);
  const [rateLimits, setRateLimits] = useAtom(rateLimitsAtom);
  const [chatHistory, setChatHistory] = useAtom(chatHistoryAtom);

  const isMountedRef = useRef(true);
  const activeGenerationRef = useRef<ActiveGeneration | null>(null);

  const clearActiveGenerationFlag = useCallback(
    (active: ActiveGeneration) => {
      store.set(chatHistoryAtom, (prev) =>
        updateTargetAssistantMessage(
          prev,
          active.chatId,
          active.messageId,
          () => ({
            isGenerating: false,
          }),
        ),
      );
    },
    [store],
  );

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      const active = activeGenerationRef.current;
      if (active) {
        active.abortController.abort();
        clearActiveGenerationFlag(active);
        activeGenerationRef.current = null;
      }
    };
  }, [clearActiveGenerationFlag]);

  // the lib may get reloaded (retry) while a generation is in flight, so
  // always validate against the latest one
  const mermaidToExcalidrawLibRef = useRef(mermaidToExcalidrawLib);
  mermaidToExcalidrawLibRef.current = mermaidToExcalidrawLib;

  // generated mermaid that couldn't be validated because the lib failed to
  // load (e.g. offline) -> validated once the lib loads
  const [pendingValidation, setPendingValidation] =
    useState<PendingValidation | null>(null);

  const validateMermaid = useCallback(
    async (
      { parseMermaidToExcalidraw }: Awaited<MermaidToExcalidrawLibProps["api"]>,
      mermaidDefinition: string,
      targetChatId: string,
      assistantMessageId: string | null,
    ) => {
      if (
        !isMountedRef.current ||
        !assistantMessageId ||
        store.get(chatHistoryAtom).id !== targetChatId
      ) {
        return;
      }

      try {
        await parseMermaidToExcalidraw(mermaidDefinition);
        if (!isMountedRef.current) {
          return;
        }
        trackEvent("ai", "mermaid parse success", "ttd");
      } catch (error: unknown) {
        if (!isMountedRef.current) {
          return;
        }
        const currentHistory = store.get(chatHistoryAtom);
        if (currentHistory.id !== targetChatId) {
          return;
        }
        const lastAssistantMessage = getLastAssistantMessage(currentHistory);
        if (
          !lastAssistantMessage ||
          lastAssistantMessage.id !== assistantMessageId ||
          lastAssistantMessage.isGenerating
        ) {
          return;
        }
        if (isModuleLoadError(error)) {
          // not a syntax error, but a diagram chunk failing to load
          setPendingValidation({
            chatId: targetChatId,
            messageId: assistantMessageId,
            mermaidDefinition,
          });
          return;
        }
        trackEvent("ai", "mermaid parse failed", "ttd");
        const _error = new Error(
          getErrorMessage(error) || t("chat.errors.mermaidParseError"),
        );
        setChatHistory((prev) =>
          updateTargetAssistantMessage(
            prev,
            targetChatId,
            assistantMessageId,
            () => ({
              isGenerating: false,
              error: _error.message,
              errorType: "parse",
              errorDetails: undefined,
            }),
          ),
        );
        setError(_error);
      }
    },
    [store, setChatHistory, setError],
  );

  useEffect(() => {
    if (
      pendingValidation === null ||
      mermaidToExcalidrawLib.status !== "loaded"
    ) {
      return;
    }
    const pending = pendingValidation;
    setPendingValidation(null);

    // skip if the user has moved on (new generation, switched chats, ...)
    if (chatHistory.id !== pending.chatId) {
      return;
    }
    const lastAssistantMessage = getLastAssistantMessage(chatHistory);
    if (
      !lastAssistantMessage ||
      lastAssistantMessage.id !== pending.messageId ||
      lastAssistantMessage.isGenerating ||
      lastAssistantMessage.error ||
      (lastAssistantMessage.content ?? "") !== pending.mermaidDefinition
    ) {
      return;
    }

    mermaidToExcalidrawLib.api.then(
      (api) => {
        if (!isMountedRef.current) {
          return;
        }
        return validateMermaid(
          api,
          pending.mermaidDefinition,
          pending.chatId,
          pending.messageId,
        );
      },
      () => {},
    );
  }, [pendingValidation, mermaidToExcalidrawLib, chatHistory, validateMermaid]);

  const validatePrompt = (prompt: string): boolean => {
    if (
      prompt.length > MAX_PROMPT_LENGTH ||
      prompt.length < MIN_PROMPT_LENGTH ||
      rateLimits?.rateLimitRemaining === 0
    ) {
      if (prompt.length < MIN_PROMPT_LENGTH) {
        setError(
          new Error(
            t("chat.errors.promptTooShort", { min: MIN_PROMPT_LENGTH }),
          ),
        );
      }
      if (prompt.length > MAX_PROMPT_LENGTH) {
        setError(
          new Error(t("chat.errors.promptTooLong", { max: MAX_PROMPT_LENGTH })),
        );
      }

      return false;
    }
    return true;
  };

  const onGenerate: TTTDDialog.OnGenerate = async ({
    prompt,
    isRepairFlow = false,
  }) => {
    if (!validatePrompt(prompt)) {
      return;
    }

    const prevActive = activeGenerationRef.current;
    if (prevActive) {
      prevActive.abortController.abort();
      clearActiveGenerationFlag(prevActive);
      activeGenerationRef.current = null;
    }

    setError(null);
    setPendingValidation(null);

    const abortController = new AbortController();

    let targetChatId = store.get(chatHistoryAtom).id;
    let assistantMessageId: string | null = null;
    let previousMessages: LLMMessage[] = [];

    if (!isRepairFlow) {
      setChatHistory((prev) => {
        targetChatId = prev.id;
        previousMessages = getMessagesForLLM(prev);
        const next = addMessages(prev, [
          {
            type: "user",
            content: prompt,
          },
          {
            type: "assistant",
            content: "",
            isGenerating: true,
            renderer: "pele",
          },
        ]);
        assistantMessageId =
          next.messages[next.messages.length - 1]?.id ?? null;
        return next;
      });
    } else {
      setChatHistory((prev) => {
        targetChatId = prev.id;
        previousMessages = getMessagesForLLM(prev);
        const lastAssistant = getLastAssistantMessage(prev);
        if (!lastAssistant) {
          return prev;
        }
        assistantMessageId = lastAssistant.id;
        return updateTargetAssistantMessage(
          prev,
          targetChatId,
          assistantMessageId,
          () => ({
            isGenerating: true,
            content: "",
            error: undefined,
            errorType: undefined,
            errorDetails: undefined,
          }),
        );
      });
    }

    if (!assistantMessageId) {
      return;
    }

    activeGenerationRef.current = {
      abortController,
      chatId: targetChatId,
      messageId: assistantMessageId,
    };
    const isLatestGeneration = () =>
      activeGenerationRef.current?.abortController === abortController;

    try {
      trackEvent("ai", "generate", "ttd");

      const messages: LLMMessage[] = [
        ...previousMessages.slice(-3),
        { role: "user", content: prompt },
      ];

      const { generatedResponse, error, rateLimit, rateLimitRemaining } =
        await onTextSubmit({
          messages,
          onStreamCreated: () => {
            if (!isMountedRef.current || abortController.signal.aborted) {
              return;
            }
            if (isRepairFlow) {
              setChatHistory((prev) =>
                updateTargetAssistantMessage(
                  prev,
                  targetChatId,
                  assistantMessageId,
                  () => ({
                    content: "",
                    error: "",
                    isGenerating: true,
                  }),
                ),
              );
            }
          },
          onChunk: (chunk: string) => {
            if (!isMountedRef.current || abortController.signal.aborted) {
              return;
            }
            setChatHistory((prev) =>
              updateTargetAssistantMessage(
                prev,
                targetChatId,
                assistantMessageId,
                (message) => ({
                  content: (message.content ?? "") + chunk,
                }),
              ),
            );
          },
          signal: abortController.signal,
        });

      if (!isMountedRef.current || !isLatestGeneration()) {
        return;
      }

      setChatHistory((prev) =>
        updateTargetAssistantMessage(
          prev,
          targetChatId,
          assistantMessageId,
          () => ({
            isGenerating: false,
          }),
        ),
      );

      const isAborted =
        abortController.signal.aborted ||
        error?.name === "AbortError" ||
        error?.message === "Aborted";

      // do nothing if the request was aborted by the user
      if (isAborted) {
        return;
      }

      if (isFiniteNumber(rateLimit) && isFiniteNumber(rateLimitRemaining)) {
        setRateLimits({ rateLimit, rateLimitRemaining });
      }

      if (error?.status === 429 || rateLimitRemaining === 0) {
        setChatHistory((prev) => {
          if (prev.id !== targetChatId) {
            return prev;
          }
          let nextHistory = prev;
          if (error?.status === 429 && assistantMessageId) {
            nextHistory = {
              ...nextHistory,
              messages: nextHistory.messages.filter(
                (msg) => msg.id !== assistantMessageId,
              ),
            };
          }

          nextHistory = {
            ...nextHistory,
            messages: nextHistory.messages.filter(
              (msg) =>
                msg.type !== "warning" ||
                msg.warningType === "rateLimitExceeded" ||
                msg.warningType === "messageLimitExceeded",
            ),
          };
          return addMessages(nextHistory, [
            {
              type: "warning",
              warningType:
                rateLimitRemaining === 0
                  ? "messageLimitExceeded"
                  : "rateLimitExceeded",
            },
          ]);
        });
      }

      if (error) {
        const _error = new Error(
          error.message || t("chat.errors.requestFailed"),
        );
        if (error.status !== 429) {
          setChatHistory((prev) =>
            updateTargetAssistantMessage(
              prev,
              targetChatId,
              assistantMessageId,
              () => ({
                isGenerating: false,
                error: _error.message,
                errorType: "network",
                errorDetails: undefined,
              }),
            ),
          );
        }
        if (store.get(chatHistoryAtom).id === targetChatId) {
          setError(_error);
        }

        return;
      }

      if (store.get(chatHistoryAtom).id !== targetChatId) {
        return;
      }

      let api;
      try {
        api = await mermaidToExcalidrawLibRef.current.api;
      } catch (libError: unknown) {
        console.error("Failed to load mermaid-to-excalidraw", libError);
        if (
          isMountedRef.current &&
          isLatestGeneration() &&
          assistantMessageId &&
          store.get(chatHistoryAtom).id === targetChatId
        ) {
          setPendingValidation({
            chatId: targetChatId,
            messageId: assistantMessageId,
            mermaidDefinition: generatedResponse ?? "",
          });
        }
        return;
      }

      if (!isMountedRef.current || !isLatestGeneration()) {
        return;
      }

      await validateMermaid(
        api,
        generatedResponse ?? "",
        targetChatId,
        assistantMessageId,
      );
    } catch (error: unknown) {
      if (!isMountedRef.current || !isLatestGeneration()) {
        return;
      }

      const errorName = getErrorName(error);
      const errorMessage = getErrorMessage(error);
      const isAborted =
        abortController.signal.aborted ||
        errorName === "AbortError" ||
        errorMessage === "Aborted";

      if (isAborted) {
        setChatHistory((prev) =>
          updateTargetAssistantMessage(
            prev,
            targetChatId,
            assistantMessageId,
            () => ({
              isGenerating: false,
            }),
          ),
        );
        return;
      }

      const _error = new Error(
        errorMessage || t("chat.errors.generationFailed"),
      );
      setChatHistory((prev) =>
        updateTargetAssistantMessage(
          prev,
          targetChatId,
          assistantMessageId,
          () => ({
            isGenerating: false,
            error: _error.message,
            errorType: "other",
            errorDetails: undefined,
          }),
        ),
      );
      if (store.get(chatHistoryAtom).id === targetChatId) {
        setError(_error);
      }
    } finally {
      if (activeGenerationRef.current?.abortController === abortController) {
        activeGenerationRef.current = null;
      }
    }
  };

  const handleAbort = () => {
    const active = activeGenerationRef.current;
    if (active) {
      active.abortController.abort();
      clearActiveGenerationFlag(active);
    }
  };

  return {
    onGenerate,
    handleAbort,
  };
};
