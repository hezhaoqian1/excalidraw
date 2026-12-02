import { useCallback, useEffect } from "react";
import { randomId } from "@excalidraw/common";

import { atom, useAtom, useStore } from "../../editor-jotai";

import { chatHistoryAtom } from "./TTDContext";

import type { SavedChat, SavedChats, TTDPersistenceAdapter } from "./types";

interface UseTTDChatStorageProps {
  persistenceAdapter: TTDPersistenceAdapter;
}

interface UseTTDChatStorageReturn {
  savedChats: SavedChats;
  saveCurrentChat: () => Promise<void>;
  deleteChat: (chatId: string) => Promise<SavedChats>;
  restoreChat: (chat: SavedChat) => SavedChat;
  createNewChatId: () => Promise<string>;
}

const generateChatTitle = (firstMessage: string): string => {
  const trimmed = firstMessage.trim();
  if (trimmed.length <= 50) {
    return trimmed;
  }
  return `${trimmed.substring(0, 47)}...`;
};

// Shared atom for saved chats - starts empty, populated via onLoadChats
export const savedChatsAtom = atom<SavedChats>([]);
export const isLoadingChatsAtom = atom<boolean>(false);
export const chatsLoadedAtom = atom<boolean>(false);

export const useTTDChatStorage = ({
  persistenceAdapter,
}: UseTTDChatStorageProps): UseTTDChatStorageReturn => {
  const store = useStore();
  const [chatHistory] = useAtom(chatHistoryAtom);
  const [savedChats, setSavedChats] = useAtom(savedChatsAtom);
  const [, setIsLoading] = useAtom(isLoadingChatsAtom);
  const [chatsLoaded, setChatsLoaded] = useAtom(chatsLoadedAtom);

  const lastMessageInHistory =
    chatHistory?.messages[chatHistory?.messages.length - 1];

  // INITIAL LOAD
  useEffect(() => {
    if (store.get(chatsLoadedAtom) || store.get(isLoadingChatsAtom)) {
      return;
    }

    let cancelled = false;
    let finished = false;
    setIsLoading(true);

    (async () => {
      try {
        const chats = await persistenceAdapter.loadChats();
        if (cancelled) {
          return;
        }
        setSavedChats(chats);
        setChatsLoaded(true);
      } catch (error) {
        if (cancelled) {
          return;
        }
        console.warn("Failed to load chats:", error);
        setSavedChats([]);
        setChatsLoaded(true);
      } finally {
        if (!cancelled) {
          finished = true;
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (!finished) {
        setIsLoading(false);
      }
    };
  }, [store, setSavedChats, setIsLoading, setChatsLoaded, persistenceAdapter]);

  const saveCurrentChat = useCallback(async () => {
    if (!store.get(chatsLoadedAtom)) {
      return;
    }

    const currentChatHistory = store.get(chatHistoryAtom);
    if (currentChatHistory.messages.length === 0) {
      return;
    }

    const firstUserMessage = currentChatHistory.messages.find(
      (msg) => msg.type === "user",
    );
    if (!firstUserMessage || typeof firstUserMessage.content !== "string") {
      return;
    }

    const title = generateChatTitle(firstUserMessage.content);
    const filteredMessages = currentChatHistory.messages.filter(
      (msg) => msg.type === "user" || msg.type === "assistant",
    );

    const currentSavedChats = store.get(savedChatsAtom);
    const existingChat = currentSavedChats.find(
      (chat) => chat.id === currentChatHistory.id,
    );

    const messagesChanged =
      !existingChat ||
      existingChat.messages.length !== filteredMessages.length ||
      existingChat.messages.some(
        (msg, i) =>
          msg.id !== filteredMessages[i]?.id ||
          msg.content !== filteredMessages[i]?.content,
      );

    const hasPersistedChanges =
      messagesChanged ||
      existingChat.title !== title ||
      existingChat.currentPrompt !== currentChatHistory.currentPrompt ||
      existingChat.messages.some(
        (msg, i) =>
          msg.error !== filteredMessages[i]?.error ||
          msg.errorType !== filteredMessages[i]?.errorType ||
          Boolean(msg.isGenerating) !==
            Boolean(filteredMessages[i]?.isGenerating),
      );

    if (!hasPersistedChanges) {
      return;
    }

    const chatToSave: SavedChat = {
      id: currentChatHistory.id,
      title,
      messages: filteredMessages.map((msg) => ({
        ...msg,
        timestamp:
          msg.timestamp instanceof Date
            ? msg.timestamp
            : new Date(msg.timestamp),
      })),
      currentPrompt: currentChatHistory.currentPrompt,
      timestamp: messagesChanged
        ? Date.now()
        : existingChat?.timestamp ?? Date.now(),
    };

    const updatedChats = [
      ...currentSavedChats.filter((chat) => chat.id !== currentChatHistory.id),
      chatToSave,
    ]
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 10);

    setSavedChats(updatedChats);

    try {
      await persistenceAdapter.saveChats(updatedChats);
    } catch (error) {
      console.warn("Failed to save chats:", error);
    }
  }, [store, setSavedChats, persistenceAdapter]);

  // Auto-save when generation completes (and once initial chats have loaded)
  useEffect(() => {
    if (!chatsLoaded || lastMessageInHistory?.isGenerating) {
      return;
    }
    saveCurrentChat();
  }, [
    chatsLoaded,
    chatHistory.id,
    chatHistory.messages?.length,
    lastMessageInHistory?.id,
    lastMessageInHistory?.isGenerating,
    lastMessageInHistory?.error,
    saveCurrentChat,
  ]);

  const deleteChat = useCallback(
    async (chatId: string): Promise<SavedChats> => {
      if (!store.get(chatsLoadedAtom)) {
        return store.get(savedChatsAtom);
      }

      const updatedChats = store
        .get(savedChatsAtom)
        .filter((chat) => chat.id !== chatId);
      setSavedChats(updatedChats);

      try {
        await persistenceAdapter.saveChats(updatedChats);
      } catch (error) {
        console.warn("Failed to save after delete:", error);
      }

      return updatedChats;
    },
    [store, setSavedChats, persistenceAdapter],
  );

  const restoreChat = useCallback((chat: SavedChat): SavedChat => {
    // Save is handled by the caller after state update
    return chat;
  }, []);

  const createNewChatId = useCallback(async (): Promise<string> => {
    await saveCurrentChat();
    return randomId();
  }, [saveCurrentChat]);

  return {
    savedChats,
    saveCurrentChat,
    deleteChat,
    restoreChat,
    createNewChatId,
  };
};
