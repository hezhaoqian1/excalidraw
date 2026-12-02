import { useCallback, useEffect, useMemo, useRef } from "react";

import { isDevEnv } from "@excalidraw/common";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

import { useAtom } from "../../../editor-jotai";

import { useApp } from "../../App";

import { chatHistoryAtom, errorAtom, showPreviewAtom } from "../TTDContext";
import { convertMermaidToExcalidraw, resetPreview } from "../common";
import { isValidMermaidSyntax } from "../utils/mermaidValidation";

import { getLastAssistantMessage } from "../utils/chat";

import { useUIAppState } from "../../../context/ui-appState";

import type { BinaryFiles } from "../../../types";
import type { MermaidToExcalidrawLibProps } from "../types";

const FAST_THROTTLE_DELAY = 300;
const SLOW_THROTTLE_DELAY = 3000;
const RENDER_SPEED_THRESHOLD = 100;
const PARSE_FAIL_DELAY = 100;

interface UseMermaidRendererProps {
  mermaidToExcalidrawLib: MermaidToExcalidrawLibProps;
  canvasRef: React.RefObject<HTMLDivElement | null>;
}

export const useMermaidRenderer = ({
  mermaidToExcalidrawLib,
  canvasRef,
}: UseMermaidRendererProps) => {
  const [chatHistory] = useAtom(chatHistoryAtom);
  const [, setError] = useAtom(errorAtom);

  const [showPreview, setShowPreview] = useAtom(showPreviewAtom);
  const isRenderingRef = useRef(false);
  const isMountedRef = useRef(true);
  const renderSeqRef = useRef(0);

  const lastAssistantMessage = useMemo(
    () => getLastAssistantMessage(chatHistory),
    [chatHistory],
  );

  const data = useRef<{
    elements: readonly NonDeletedExcalidrawElement[];
    files: BinaryFiles | null;
  }>({
    elements: [],
    files: null,
  });

  const lastRenderTimeRef = useRef(0);
  const pendingContentRef = useRef<string | null>(null);
  const hasErrorOffsetRef = useRef(false);
  const currentThrottleDelayRef = useRef(FAST_THROTTLE_DELAY);

  const app = useApp();
  const { theme } = useUIAppState();

  const renderMermaid = useCallback(
    async (
      mermaidDefinition: string,
      options?: { force?: boolean },
    ): Promise<boolean> => {
      if (
        !mermaidDefinition.trim() ||
        mermaidToExcalidrawLib.status !== "loaded"
      ) {
        return false;
      }

      if (isRenderingRef.current && !options?.force) {
        return false;
      }

      const seq = ++renderSeqRef.current;
      isRenderingRef.current = true;

      const renderStartTime = performance.now();

      try {
        const result = await convertMermaidToExcalidraw({
          canvasRef,
          data,
          mermaidToExcalidrawLib,
          setError,
          mermaidDefinition,
          theme,
          renderEnvironment: app.renderEnvironment,
          shouldCommit: () =>
            isMountedRef.current && renderSeqRef.current === seq,
        });

        if (isMountedRef.current && renderSeqRef.current === seq) {
          const renderDuration = performance.now() - renderStartTime;

          if (renderDuration < RENDER_SPEED_THRESHOLD) {
            currentThrottleDelayRef.current = FAST_THROTTLE_DELAY;
          } else {
            currentThrottleDelayRef.current = SLOW_THROTTLE_DELAY;
          }

          if (!result.success && options?.force) {
            data.current = { elements: [], files: null };
          }
        }

        return result.success;
      } catch (error) {
        if (isDevEnv()) {
          console.error("Failed to render mermaid diagram", error);
        }
        return false;
      } finally {
        if (renderSeqRef.current === seq) {
          isRenderingRef.current = false;
        }
      }
    },
    [app, canvasRef, mermaidToExcalidrawLib, setError, theme],
  );

  const throttledRenderMermaid = useMemo(() => {
    const fn = async (content: string) => {
      const now = Date.now();
      const timeSinceLastRender = now - lastRenderTimeRef.current;
      const throttleDelay = currentThrottleDelayRef.current;

      if (!isValidMermaidSyntax(content)) {
        if (!hasErrorOffsetRef.current) {
          lastRenderTimeRef.current = Math.max(
            lastRenderTimeRef.current,
            now - throttleDelay + PARSE_FAIL_DELAY,
          );
          hasErrorOffsetRef.current = true;
        }
        pendingContentRef.current = content;
        return;
      }

      hasErrorOffsetRef.current = false;

      if (timeSinceLastRender < throttleDelay) {
        pendingContentRef.current = content;
        return;
      }

      pendingContentRef.current = null;
      const success = await renderMermaid(content);
      if (!isMountedRef.current) {
        return;
      }
      lastRenderTimeRef.current = Date.now();

      if (!success) {
        lastRenderTimeRef.current =
          lastRenderTimeRef.current - throttleDelay + PARSE_FAIL_DELAY;
        hasErrorOffsetRef.current = true;
      }
    };

    fn.flush = async () => {
      if (pendingContentRef.current) {
        const content = pendingContentRef.current;
        pendingContentRef.current = null;
        await renderMermaid(content);
        if (!isMountedRef.current) {
          return;
        }
        lastRenderTimeRef.current = Date.now();
      }
    };

    fn.cancel = () => {
      pendingContentRef.current = null;
    };

    return fn;
  }, [renderMermaid]);

  const resetThrottleState = useCallback(() => {
    lastRenderTimeRef.current = 0;
    pendingContentRef.current = null;
    hasErrorOffsetRef.current = false;
    currentThrottleDelayRef.current = FAST_THROTTLE_DELAY;
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      renderSeqRef.current += 1;
      isRenderingRef.current = false;
      pendingContentRef.current = null;
    };
  }, []);

  // Keep rendering during streaming, on completion, and when switching chats
  useEffect(() => {
    if (lastAssistantMessage?.content && lastAssistantMessage?.isGenerating) {
      if (showPreview) {
        throttledRenderMermaid(lastAssistantMessage.content);
      }
      return;
    }

    throttledRenderMermaid.cancel();
    resetThrottleState();

    if (
      lastAssistantMessage?.content &&
      !lastAssistantMessage.error &&
      showPreview
    ) {
      renderMermaid(lastAssistantMessage.content, { force: true });
    } else {
      renderSeqRef.current += 1;
      isRenderingRef.current = false;
      if (!lastAssistantMessage?.content || lastAssistantMessage.error) {
        data.current = { elements: [], files: null };
      }
    }
  }, [
    chatHistory?.id,
    lastAssistantMessage?.isGenerating,
    lastAssistantMessage?.content,
    lastAssistantMessage?.error,
    showPreview,
    renderMermaid,
    throttledRenderMermaid,
    resetThrottleState,
  ]);

  useEffect(() => {
    if (
      !chatHistory.messages?.filter((msg) => msg.type === "assistant").length
    ) {
      renderSeqRef.current += 1;
      isRenderingRef.current = false;
      throttledRenderMermaid.cancel();
      resetThrottleState();
      resetPreview({ canvasRef, setError, data });
      setShowPreview(false);
    } else if (!showPreview) {
      setShowPreview(true);
    }
  }, [
    chatHistory.messages,
    setShowPreview,
    canvasRef,
    showPreview,
    throttledRenderMermaid,
    resetThrottleState,
    setError,
  ]);

  return {
    data,
  };
};
