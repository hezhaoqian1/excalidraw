import { useCallback, useEffect, useRef, useState } from "react";
import { randomId } from "@excalidraw/common";

import { useSetAtom, useStore } from "../../../editor-jotai";

import { errorAtom, chatHistoryAtom } from "../TTDContext";

import { chatsLoadedAtom, useTTDChatStorage } from "../useTTDChatStorage";

import { getLastAssistantMessage } from "../utils/chat";

import type { SavedChat, TTDPersistenceAdapter } from "../types";

interface UseChatManagementProps {
  persistenceAdapter: TTDPersistenceAdapter;
}

export const useChatManagement = ({
  persistenceAdapter,
}: UseChatManagementProps) => {
  const store = useStore();
  const setError = useSetAtom(errorAtom);
  const setChatHistory = useSetAtom(chatHistoryAtom);
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const { restoreChat, deleteChat, createNewChatId } = useTTDChatStorage({
    persistenceAdapter,
  });

  const applyChatToState = useCallback(
    (chat: SavedChat) => {
      const restoredMessages = chat.messages.map((msg) => ({
        ...msg,
        ...(msg.isGenerating ? { isGenerating: false } : {}),
        timestamp:
          msg.timestamp instanceof Date
            ? msg.timestamp
            : new Date(msg.timestamp),
      }));

      const history = {
        id: chat.id,
        messages: restoredMessages,
        currentPrompt: "",
      };

      const lastAssistantMsg = getLastAssistantMessage(history);

      setError(
        lastAssistantMsg?.error ? new Error(lastAssistantMsg?.error) : null,
      );
      setChatHistory(history);
    },
    [setError, setChatHistory],
  );

  const resetChatState = useCallback(async () => {
    const activeChatIdBeforeReset = store.get(chatHistoryAtom).id;
    const newSessionId = await createNewChatId();
    if (
      !isMountedRef.current ||
      store.get(chatHistoryAtom).id !== activeChatIdBeforeReset
    ) {
      return;
    }
    setChatHistory({
      id: newSessionId,
      messages: [],
      currentPrompt: "",
    });
    setError(null);
  }, [store, createNewChatId, setChatHistory, setError]);

  const onRestoreChat = useCallback(
    (chat: SavedChat) => {
      const restoredChat = restoreChat(chat);
      applyChatToState(restoredChat);

      setIsMenuOpen(false);
    },
    [restoreChat, applyChatToState],
  );

  const handleDeleteChat = useCallback(
    async (chatId: string, event: React.MouseEvent) => {
      event.stopPropagation();

      if (!store.get(chatsLoadedAtom)) {
        return;
      }

      const updatedChats = await deleteChat(chatId);

      if (!isMountedRef.current || store.get(chatHistoryAtom).id !== chatId) {
        return;
      }

      if (updatedChats.length > 0) {
        const nextChat = updatedChats[0];
        applyChatToState(nextChat);
      } else {
        setChatHistory({
          id: randomId(),
          messages: [],
          currentPrompt: "",
        });
        setError(null);
      }
    },
    [store, deleteChat, applyChatToState, setChatHistory, setError],
  );

  const handleNewChat = useCallback(async () => {
    await resetChatState();
    if (isMountedRef.current) {
      setIsMenuOpen(false);
    }
  }, [resetChatState]);

  const handleMenuToggle = useCallback(() => {
    setIsMenuOpen((prev) => !prev);
  }, []);

  const handleMenuClose = useCallback(() => {
    setIsMenuOpen(false);
  }, []);

  return {
    isMenuOpen,
    onRestoreChat,
    handleDeleteChat,
    handleNewChat,
    handleMenuToggle,
    handleMenuClose,
  };
};
