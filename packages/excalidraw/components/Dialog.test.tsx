import { fireEvent, render } from "@testing-library/react";
import React from "react";
import { vi } from "vitest";

import { EditorJotaiProvider } from "../editor-jotai";

import { Dialog } from "./Dialog";

const mockContext = vi.hoisted(() => ({
  id: "test-excalidraw",
  container: null as HTMLDivElement | null,
  formFactor: "desktop" as "desktop" | "phone",
  setAppState: vi.fn(),
}));

vi.mock("./App", () => ({
  useExcalidrawContainer: () => ({
    id: mockContext.id,
    container: mockContext.container,
  }),
  useEditorInterface: () => ({
    formFactor: mockContext.formFactor,
  }),
  useExcalidrawSetAppState: () => mockContext.setAppState,
}));

vi.mock("../context/ui-appState", () => ({
  useUIAppState: () => ({
    theme: "light",
  }),
}));

const createPopoutEnvironment = () => {
  const popoutDoc = document.implementation.createHTMLDocument("popout");
  const excalidrawContainer = popoutDoc.createElement("div");
  popoutDoc.body.appendChild(excalidrawContainer);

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

  return {
    popoutDoc,
    excalidrawContainer,
    ownerSetTimeout,
    ownerClearTimeout,
  };
};

describe("Dialog hardening (#131)", () => {
  let hostContainer: HTMLDivElement;

  beforeEach(() => {
    hostContainer = document.createElement("div");
    document.body.appendChild(hostContainer);
    mockContext.container = hostContainer;
    mockContext.formFactor = "desktop";
    mockContext.setAppState.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    hostContainer.remove();
    mockContext.container = null;
  });

  it("closes cleanly and invokes onCloseRequest when lastActiveElement is null or non-focusable, and restores focus via ownerDocument", () => {
    const uncaughtErrors: unknown[] = [];
    const onWindowError = (event: ErrorEvent) => {
      event.preventDefault();
      uncaughtErrors.push(event.error);
    };
    window.addEventListener("error", onWindowError);

    const origActiveDesc = Object.getOwnPropertyDescriptor(
      Document.prototype,
      "activeElement",
    );
    const origOwnActiveDesc = Object.getOwnPropertyDescriptor(
      document,
      "activeElement",
    );

    try {
      // 1. activeElement === null on current document
      let docActiveEl: Element | null = null;
      Object.defineProperty(document, "activeElement", {
        configurable: true,
        get: () => docActiveEl,
      });

      const mount1 = document.createElement("div");
      document.body.appendChild(mount1);
      const onCloseNull = vi.fn();
      const viewNull = render(
        <EditorJotaiProvider>
          <Dialog title="Null Active" onCloseRequest={onCloseNull}>
            <button type="button">OK</button>
          </Dialog>
        </EditorJotaiProvider>,
        { container: mount1 },
      );

      const bgNull =
        document.body.querySelector<HTMLDivElement>(".Modal__background")!;
      expect(bgNull).not.toBeNull();
      fireEvent.click(bgNull);
      expect(uncaughtErrors).toEqual([]);
      expect(onCloseNull).toHaveBeenCalledTimes(1);
      viewNull.unmount();
      mount1.remove();

      // 2. activeElement lacks a callable .focus() method
      docActiveEl = { tagName: "CUSTOM" } as unknown as Element;
      const mount2 = document.createElement("div");
      document.body.appendChild(mount2);
      const onCloseNonFocusable = vi.fn();
      const viewNonFocusable = render(
        <EditorJotaiProvider>
          <Dialog
            title="Non-focusable Active"
            onCloseRequest={onCloseNonFocusable}
          >
            <button type="button">OK</button>
          </Dialog>
        </EditorJotaiProvider>,
        { container: mount2 },
      );

      const bgNonFocusable =
        document.body.querySelector<HTMLDivElement>(".Modal__background")!;
      fireEvent.click(bgNonFocusable);
      expect(uncaughtErrors).toEqual([]);
      expect(onCloseNonFocusable).toHaveBeenCalledTimes(1);
      viewNonFocusable.unmount();
      mount2.remove();

      // 3. activeElement on container.ownerDocument (popoutDoc) is restored on close
      const { popoutDoc, excalidrawContainer } = createPopoutEnvironment();
      mockContext.container = excalidrawContainer;
      const triggerBtn = popoutDoc.createElement("button");
      popoutDoc.body.appendChild(triggerBtn);
      const focusSpy = vi.spyOn(triggerBtn, "focus");
      Object.defineProperty(popoutDoc, "activeElement", {
        configurable: true,
        get: () => triggerBtn,
      });

      const mount3 = popoutDoc.createElement("div");
      popoutDoc.body.appendChild(mount3);
      const onCloseFocusable = vi.fn();
      const viewFocusable = render(
        <EditorJotaiProvider>
          <Dialog title="Popout Active" onCloseRequest={onCloseFocusable}>
            <button type="button">OK</button>
          </Dialog>
        </EditorJotaiProvider>,
        { container: mount3 },
      );

      const bgFocusable =
        popoutDoc.body.querySelector<HTMLDivElement>(".Modal__background")!;
      fireEvent.click(bgFocusable);
      expect(focusSpy).toHaveBeenCalledTimes(1);
      expect(onCloseFocusable).toHaveBeenCalledTimes(1);
      viewFocusable.unmount();
    } finally {
      window.removeEventListener("error", onWindowError);
      if (origOwnActiveDesc) {
        Object.defineProperty(document, "activeElement", origOwnActiveDesc);
      } else {
        delete (document as unknown as { activeElement?: Element | null })
          .activeElement;
        if (origActiveDesc) {
          Object.defineProperty(
            Document.prototype,
            "activeElement",
            origActiveDesc,
          );
        }
      }
    }
  });

  it("does not throw when pressing Tab or Shift+Tab inside a Dialog with zero focusable elements", () => {
    const uncaughtErrors: unknown[] = [];
    const onWindowError = (event: ErrorEvent) => {
      event.preventDefault();
      uncaughtErrors.push(event.error);
    };
    window.addEventListener("error", onWindowError);

    const view = render(
      <EditorJotaiProvider>
        <Dialog title="No Focusables" onCloseRequest={vi.fn()}>
          <div>Plain text only</div>
        </Dialog>
      </EditorJotaiProvider>,
      { container: hostContainer },
    );

    try {
      const island = document.body.querySelector<HTMLDivElement>(".Island")!;
      expect(island).not.toBeNull();

      island.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          bubbles: true,
          cancelable: true,
        }),
      );
      island.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );

      expect(uncaughtErrors).toEqual([]);
    } finally {
      window.removeEventListener("error", onWindowError);
      view.unmount();
    }
  });

  it("wraps Tab and Shift+Tab focus using islandNode.ownerDocument.activeElement", () => {
    const { popoutDoc, excalidrawContainer } = createPopoutEnvironment();
    mockContext.container = excalidrawContainer;

    let popoutActiveElement: Element | null = null;
    Object.defineProperty(popoutDoc, "activeElement", {
      configurable: true,
      get: () => popoutActiveElement,
    });

    const view = render(
      <EditorJotaiProvider>
        <Dialog title="Focus Trap" autofocus={false} onCloseRequest={vi.fn()}>
          <button type="button" data-testid="btn-first">
            First
          </button>
          <button type="button" data-testid="btn-second">
            Second
          </button>
        </Dialog>
      </EditorJotaiProvider>,
      { container: excalidrawContainer },
    );

    try {
      const island = popoutDoc.body.querySelector<HTMLDivElement>(".Island")!;
      const firstBtn = popoutDoc.body.querySelector<HTMLButtonElement>(
        '[data-testid="btn-first"]',
      )!;
      const secondBtn = popoutDoc.body.querySelector<HTMLButtonElement>(
        '[data-testid="btn-second"]',
      )!;
      const firstFocusSpy = vi.spyOn(firstBtn, "focus");
      const secondFocusSpy = vi.spyOn(secondBtn, "focus");

      // Shift+Tab on first focusable element wraps to last
      popoutActiveElement = firstBtn;
      const shiftTabEvent = new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      });
      island.dispatchEvent(shiftTabEvent);
      expect(secondFocusSpy).toHaveBeenCalledTimes(1);
      expect(shiftTabEvent.defaultPrevented).toBe(true);

      // Tab on last focusable element wraps to first
      popoutActiveElement = secondBtn;
      const tabEvent = new KeyboardEvent("keydown", {
        key: "Tab",
        shiftKey: false,
        bubbles: true,
        cancelable: true,
      });
      island.dispatchEvent(tabEvent);
      expect(firstFocusSpy).toHaveBeenCalledTimes(1);
      expect(tabEvent.defaultPrevented).toBe(true);
    } finally {
      view.unmount();
    }
  });

  it("cancels autofocus timer on ownerDocument.defaultView on unmount and skips scheduling when autofocus is false", () => {
    vi.useFakeTimers();
    const {
      popoutDoc,
      excalidrawContainer,
      ownerSetTimeout,
      ownerClearTimeout,
    } = createPopoutEnvironment();
    mockContext.container = excalidrawContainer;

    const view = render(
      <EditorJotaiProvider>
        <Dialog title="Autofocus Cleanup" onCloseRequest={vi.fn()}>
          <button type="button" data-testid="auto-btn">
            Action
          </button>
        </Dialog>
      </EditorJotaiProvider>,
      { container: excalidrawContainer },
    );

    const btn = popoutDoc.body.querySelector<HTMLButtonElement>(
      '[data-testid="auto-btn"]',
    )!;
    const focusSpy = vi.spyOn(btn, "focus");

    expect(ownerSetTimeout).toHaveBeenCalledTimes(1);
    const scheduledId = ownerSetTimeout.mock.results[0].value;

    // Unmount before autofocus timeout runs
    view.unmount();

    expect(ownerClearTimeout).toHaveBeenCalledTimes(1);
    expect(ownerClearTimeout).toHaveBeenCalledWith(scheduledId);

    vi.runAllTimers();
    expect(focusSpy).not.toHaveBeenCalled();

    // autofocus={false} must not schedule an autofocus timer at all
    ownerSetTimeout.mockClear();
    ownerClearTimeout.mockClear();

    const mountNoAutofocus = popoutDoc.createElement("div");
    popoutDoc.body.appendChild(mountNoAutofocus);
    const viewNoAutofocus = render(
      <EditorJotaiProvider>
        <Dialog title="No Autofocus" autofocus={false} onCloseRequest={vi.fn()}>
          <button type="button">Action</button>
        </Dialog>
      </EditorJotaiProvider>,
      { container: mountNoAutofocus },
    );
    expect(ownerSetTimeout).not.toHaveBeenCalled();
    viewNoAutofocus.unmount();
  });
});
