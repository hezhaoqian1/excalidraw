import React from "react";
import { act, fireEvent, render } from "@testing-library/react";
import { vi } from "vitest";

import { Excalidraw } from "../index";
import { render as renderApp } from "../tests/test-utils";

import { Toast } from "./Toast";

describe("Toast", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("should close after its duration, however often its host re-renders it", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    // a new onClose each render, as a host's inline one is
    const renderToast = () => (
      <Toast message="hello" duration={1000} onClose={() => onClose()} />
    );
    const { rerender } = render(renderToast());
    for (let elapsed = 0; elapsed < 1000; elapsed += 250) {
      expect(onClose).not.toHaveBeenCalled();
      rerender(renderToast());
      act(() => {
        vi.advanceTimersByTime(250);
      });
    }
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("should give a toast shown again its full duration", async () => {
    await renderApp(<Excalidraw />);
    vi.useFakeTimers();
    const showToast = () =>
      act(() => {
        window.h.app.setToast({ message: "hello", duration: 1000 });
      });
    const advanceTimersByTime = (ms: number) =>
      act(() => {
        vi.advanceTimersByTime(ms);
      });

    showToast();
    advanceTimersByTime(900);
    // the same message, but another toast
    showToast();
    advanceTimersByTime(900);
    expect(window.h.state.toast).not.toBe(null);
    advanceTimersByTime(100);
    expect(window.h.state.toast).toBe(null);
  });

  it("Toast.ProgressBar clamps, rounds, and applies 5% minimum width instead of capping at 5% (#130)", () => {
    const cases: Array<[number, string]> = [
      [0, "5%"],
      [0.02, "5%"],
      [0.5, "50%"],
      [1, "100%"],
      [1.5, "100%"],
      [-0.5, "5%"],
      [Number.NaN, "5%"],
      [Infinity, "100%"],
      [-Infinity, "5%"],
    ];

    for (const [progress, expectedWidth] of cases) {
      const { container, unmount } = render(
        <Toast.ProgressBar progress={progress} />,
      );
      const fill = container.querySelector<HTMLDivElement>(
        ".Toast__progress-bar-fill",
      );
      expect(fill).not.toBeNull();
      expect(fill!.style.width).toBe(expectedWidth);
      unmount();
    }
  });

  it("does not auto-close for Infinity, -Infinity, NaN, 0, or negative durations (#130)", () => {
    vi.useFakeTimers();

    for (const duration of [Infinity, -Infinity, Number.NaN, 0, -100]) {
      const onClose = vi.fn();
      const { unmount } = render(
        <Toast message="persistent" duration={duration} onClose={onClose} />,
      );

      act(() => {
        vi.advanceTimersByTime(10_000);
      });
      expect(onClose).not.toHaveBeenCalled();
      unmount();
    }
  });

  it("clears previous timers on repeated mouseLeave events without mouseEnter (#130)", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const { container } = render(
      <Toast message="hoverable" duration={1000} onClose={onClose} />,
    );
    const toastEl = container.querySelector<HTMLDivElement>(".Toast")!;

    act(() => {
      vi.advanceTimersByTime(600);
    });
    // Fire mouseLeave without prior mouseEnter -> must cancel original 1000ms timer
    fireEvent.mouseLeave(toastEl);

    act(() => {
      vi.advanceTimersByTime(600);
    });
    // 1200ms elapsed since mount, 600ms since first mouseLeave -> must NOT have closed yet
    expect(onClose).not.toHaveBeenCalled();

    // Fire a second mouseLeave without mouseEnter -> must reset timer again
    fireEvent.mouseLeave(toastEl);
    act(() => {
      vi.advanceTimersByTime(999);
    });
    expect(onClose).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Advancing further must not fire any leaked duplicate timer
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("schedules and cancels pending timer on mounted node ownerDocument.defaultView upon unmount (#130)", () => {
    const popoutDoc = document.implementation.createHTMLDocument("popout");
    const popoutContainer = popoutDoc.createElement("div");
    popoutDoc.body.appendChild(popoutContainer);

    const ownerSetTimeout = vi.fn((cb: () => void, ms?: number) =>
      globalThis.setTimeout(cb, ms),
    );
    const ownerClearTimeout = vi.fn((id: ReturnType<typeof setTimeout>) =>
      globalThis.clearTimeout(id),
    );

    const ownerWindowProxy = new Proxy(window, {
      get(target, prop) {
        if (prop === "setTimeout") {
          return ownerSetTimeout;
        }
        if (prop === "clearTimeout") {
          return ownerClearTimeout;
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });

    Object.defineProperty(popoutDoc, "defaultView", {
      configurable: true,
      value: ownerWindowProxy,
    });

    const onClose = vi.fn();
    const { unmount } = render(
      <Toast message="popout toast" duration={1000} onClose={onClose} />,
      { container: popoutContainer },
    );

    expect(ownerSetTimeout).toHaveBeenCalledTimes(1);
    const scheduledId = ownerSetTimeout.mock.results[0].value;

    unmount();

    expect(ownerClearTimeout).toHaveBeenCalledTimes(1);
    expect(ownerClearTimeout).toHaveBeenCalledWith(scheduledId);
    expect(onClose).not.toHaveBeenCalled();
  });
});
