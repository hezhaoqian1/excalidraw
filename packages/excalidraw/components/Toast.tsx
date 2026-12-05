import { useCallback, useEffect, useRef } from "react";

import { useStableCallback } from "../hooks/useStableCallback";

import { CloseIcon } from "./icons";
import { IconButton } from "./IconButton";

import "./Toast.scss";

import type { CSSProperties, ReactNode } from "react";

const DEFAULT_TOAST_TIMEOUT = 5000;

const ProgressBar = ({ progress }: { progress: number }) => {
  const safeProgress = Number.isNaN(progress)
    ? 0
    : Math.min(1, Math.max(0, progress));
  const widthPercent = Math.max(5, Math.round(safeProgress * 100));

  return (
    <div className="Toast__progress-bar">
      <div
        className="Toast__progress-bar-fill"
        style={{
          width: `${widthPercent}%`,
        }}
      />
    </div>
  );
};

const ToastComponent = ({
  message,
  onClose,
  closable = false,
  // To prevent autoclose, pass duration as Infinity
  duration = DEFAULT_TOAST_TIMEOUT,
  action,
  timerKey,
  style,
}: {
  message: ReactNode;
  onClose: () => void;
  closable?: boolean;
  duration?: number;
  /** a link-like button after the message; it closes the toast, too */
  action?: { label: string; onClick: () => void };
  /**
   * What the toast is shown for (its host's toast object, say): shown for
   * something else, even if with the same message, it's given its full
   * duration again.
   */
  timerKey?: unknown;
  style?: CSSProperties;
}) => {
  const toastRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<{
    id: ReturnType<typeof setTimeout>;
    win: Pick<typeof globalThis, "clearTimeout">;
  } | null>(null);
  const shouldAutoClose = Number.isFinite(duration) && duration > 0;
  // the host's onClose is likely a new function each render: the timer's
  // restarted only for another toast (`timerKey`, or its message), not on a
  // render
  const stableOnClose = useStableCallback(onClose);
  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      timerRef.current.win.clearTimeout(timerRef.current.id);
      timerRef.current = null;
    }
  }, []);
  const scheduleTimeout = useCallback(() => {
    clearTimer();
    if (!shouldAutoClose) {
      return;
    }
    const win: Pick<typeof globalThis, "setTimeout" | "clearTimeout"> =
      toastRef.current?.ownerDocument.defaultView ?? globalThis;
    const id = win.setTimeout(() => {
      timerRef.current = null;
      stableOnClose();
    }, duration);
    timerRef.current = { id, win };
  }, [clearTimer, stableOnClose, duration, shouldAutoClose]);

  useEffect(() => {
    if (!shouldAutoClose) {
      clearTimer();
      return;
    }
    scheduleTimeout();
    return clearTimer;
  }, [
    clearTimer,
    scheduleTimeout,
    message,
    timerKey,
    duration,
    shouldAutoClose,
  ]);

  const onMouseEnter = shouldAutoClose ? clearTimer : undefined;
  const onMouseLeave = shouldAutoClose ? scheduleTimeout : undefined;
  return (
    <div
      ref={toastRef}
      className="Toast"
      role="status"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={style}
    >
      <div className="Toast__message">
        {message}
        {action && (
          <>
            {" "}
            <button
              type="button"
              className="Toast__action"
              onClick={() => {
                onClose();
                action.onClick();
              }}
            >
              {action.label}
            </button>
          </>
        )}
      </div>
      {closable && (
        <IconButton
          icon={CloseIcon}
          aria-label="close"
          type="icon"
          onClick={onClose}
          className="close"
        />
      )}
    </div>
  );
};

export const Toast = Object.assign(ToastComponent, { ProgressBar });
