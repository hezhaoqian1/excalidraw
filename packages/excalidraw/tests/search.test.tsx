import React from "react";
import { vi } from "vitest";

import {
  CANVAS_SEARCH_TAB,
  CLASSES,
  DEFAULT_SIDEBAR,
  KEYS,
} from "@excalidraw/common";

import type {
  ExcalidrawFrameLikeElement,
  ExcalidrawTextElement,
} from "@excalidraw/element/types";

import { searchItemInFocusAtom } from "../components/SearchMenu";
import { editorJotaiStore } from "../editor-jotai";
import { Excalidraw } from "../index";

import { API } from "./helpers/api";
import { Keyboard } from "./helpers/ui";
import { updateTextEditor } from "./queries/dom";
import { act, render, waitFor } from "./test-utils";

import type { ExcalidrawImperativeAPI } from "../types";

const { h } = window;

const querySearchInput = async () => {
  const input =
    h.app.excalidrawContainerValue.container?.querySelector<HTMLInputElement>(
      `.${CLASSES.SEARCH_MENU_INPUT_WRAPPER} input`,
    )!;
  await waitFor(() => expect(input).not.toBeNull());
  return input;
};

describe("search", () => {
  beforeEach(async () => {
    await render(<Excalidraw handleKeyboardGlobally />);
    API.setAppState({
      openSidebar: null,
    });
  });

  it("should toggle search on cmd+f", async () => {
    expect(h.app.state.openSidebar).toBeNull();

    Keyboard.withModifierKeys({ ctrl: true }, () => {
      Keyboard.keyPress(KEYS.F);
    });
    expect(h.app.state.openSidebar).not.toBeNull();
    expect(h.app.state.openSidebar?.name).toBe(DEFAULT_SIDEBAR.name);
    expect(h.app.state.openSidebar?.tab).toBe(CANVAS_SEARCH_TAB);

    const searchInput = await querySearchInput();
    expect(searchInput.matches(":focus")).toBe(true);
  });

  it("should refocus search input with cmd+f when search sidebar is still open", async () => {
    Keyboard.withModifierKeys({ ctrl: true }, () => {
      Keyboard.keyPress(KEYS.F);
    });

    const searchInput =
      h.app.excalidrawContainerValue.container?.querySelector<HTMLInputElement>(
        `.${CLASSES.SEARCH_MENU_INPUT_WRAPPER} input`,
      );

    act(() => {
      searchInput?.blur();
    });

    expect(h.app.state.openSidebar).not.toBeNull();
    expect(searchInput?.matches(":focus")).toBe(false);

    Keyboard.withModifierKeys({ ctrl: true }, () => {
      Keyboard.keyPress(KEYS.F);
    });
    expect(searchInput?.matches(":focus")).toBe(true);
  });

  it("should match text and cycle through matches on Enter", async () => {
    const scrollIntoViewMock = jest.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;

    API.setElements([
      API.createElement({ type: "text", text: "test one" }),
      API.createElement({ type: "text", text: "test two" }),
    ]);

    expect(h.app.state.openSidebar).toBeNull();

    Keyboard.withModifierKeys({ ctrl: true }, () => {
      Keyboard.keyPress(KEYS.F);
    });
    expect(h.app.state.openSidebar).not.toBeNull();
    expect(h.app.state.openSidebar?.name).toBe(DEFAULT_SIDEBAR.name);
    expect(h.app.state.openSidebar?.tab).toBe(CANVAS_SEARCH_TAB);

    const searchInput = await querySearchInput();

    expect(searchInput.matches(":focus")).toBe(true);

    updateTextEditor(searchInput, "test");

    await waitFor(() => {
      expect(h.app.state.searchMatches?.matches.length).toBe(2);
      expect(h.app.state.searchMatches?.matches[0].focus).toBe(true);
    });

    Keyboard.keyPress(KEYS.ENTER, searchInput);
    expect(h.app.state.searchMatches?.matches[0].focus).toBe(false);
    expect(h.app.state.searchMatches?.matches[1].focus).toBe(true);

    Keyboard.keyPress(KEYS.ENTER, searchInput);
    expect(h.app.state.searchMatches?.matches[0].focus).toBe(true);
    expect(h.app.state.searchMatches?.matches[1].focus).toBe(false);
  });

  it("should match text split across multiple lines", async () => {
    const scrollIntoViewMock = jest.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;

    API.setElements([
      API.createElement({
        type: "text",
        text: "",
      }),
    ]);

    API.updateElement(h.elements[0] as ExcalidrawTextElement, {
      text: "t\ne\ns\nt \nt\ne\nx\nt \ns\np\nli\nt \ni\nn\nt\no\nm\nu\nlt\ni\np\nl\ne \nli\nn\ne\ns",
      originalText: "test text split into multiple lines",
    });

    expect(h.app.state.openSidebar).toBeNull();

    Keyboard.withModifierKeys({ ctrl: true }, () => {
      Keyboard.keyPress(KEYS.F);
    });
    expect(h.app.state.openSidebar).not.toBeNull();
    expect(h.app.state.openSidebar?.name).toBe(DEFAULT_SIDEBAR.name);
    expect(h.app.state.openSidebar?.tab).toBe(CANVAS_SEARCH_TAB);

    const searchInput = await querySearchInput();

    expect(searchInput.matches(":focus")).toBe(true);

    updateTextEditor(searchInput, "test");

    await waitFor(() => {
      expect(h.app.state.searchMatches?.matches.length).toBe(1);
      expect(h.app.state.searchMatches?.matches[0]?.matchedLines?.length).toBe(
        4,
      );
    });

    updateTextEditor(searchInput, "ext spli");

    await waitFor(() => {
      expect(h.app.state.searchMatches?.matches.length).toBe(1);
      expect(h.app.state.searchMatches?.matches[0]?.matchedLines?.length).toBe(
        6,
      );
    });
  });

  it("should match frame names", async () => {
    const scrollIntoViewMock = jest.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoViewMock;

    API.setElements([
      API.createElement({
        type: "frame",
      }),
    ]);

    API.updateElement(h.elements[0] as ExcalidrawFrameLikeElement, {
      name: "Frame: name test for frame, yes, frame!",
    });

    expect(h.app.state.openSidebar).toBeNull();

    Keyboard.withModifierKeys({ ctrl: true }, () => {
      Keyboard.keyPress(KEYS.F);
    });
    expect(h.app.state.openSidebar).not.toBeNull();
    expect(h.app.state.openSidebar?.name).toBe(DEFAULT_SIDEBAR.name);
    expect(h.app.state.openSidebar?.tab).toBe(CANVAS_SEARCH_TAB);

    const searchInput = await querySearchInput();

    expect(searchInput.matches(":focus")).toBe(true);

    updateTextEditor(searchInput, "frame");

    await waitFor(() => {
      expect(h.app.state.searchMatches?.matches.length).toBe(3);
    });
  });

  describe("SearchMenu hardening (#109)", () => {
    beforeEach(() => {
      window.HTMLElement.prototype.scrollIntoView = vi.fn();
    });

    it("cancels pending debounced search on unmount and when input is cleared", async () => {
      API.setElements([
        API.createElement({ type: "text", id: "s109-alpha", text: "alpha" }),
      ]);

      Keyboard.withModifierKeys({ ctrl: true }, () => {
        Keyboard.keyPress(KEYS.F);
      });
      const searchInput = await querySearchInput();

      // Clear any leftover query from previous tests
      updateTextEditor(searchInput, "");
      await waitFor(() => {
        expect(h.app.state.searchMatches).toBeNull();
      });

      // 1. Unmount within 350ms debounce window must NOT resurrect searchMatches
      act(() => {
        updateTextEditor(searchInput, "alpha");
      });
      act(() => {
        API.setAppState({ openSidebar: null });
      });
      expect(h.app.state.searchMatches).toBeNull();

      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 450));
      });
      expect(h.app.state.searchMatches).toBeNull();

      // 2. Clearing input within 350ms debounce window must cancel pending query
      act(() => {
        API.setAppState({
          openSidebar: { name: DEFAULT_SIDEBAR.name, tab: CANVAS_SEARCH_TAB },
        });
      });
      const reopenedInput = await querySearchInput();

      act(() => {
        updateTextEditor(reopenedInput, "alpha");
      });
      act(() => {
        updateTextEditor(reopenedInput, "");
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 450));
      });
      expect(h.app.state.searchMatches).toBeNull();
    });

    it("isolates debounced searches across concurrent Excalidraw instances", async () => {
      let api1: ExcalidrawImperativeAPI | null = null;
      let api2: ExcalidrawImperativeAPI | null = null;

      const { container } = await render(
        <div>
          <div data-testid="inst-1">
            <Excalidraw
              onExcalidrawAPI={(api) => {
                api1 = api;
              }}
            />
          </div>
          <div data-testid="inst-2">
            <Excalidraw
              onExcalidrawAPI={(api) => {
                api2 = api;
              }}
            />
          </div>
        </div>,
      );

      await waitFor(() => {
        expect(api1).not.toBeNull();
        expect(api2).not.toBeNull();
      });

      const el1 = API.createElement({
        type: "text",
        id: "inst1-text",
        text: "sharedword",
      });
      const el2 = API.createElement({
        type: "text",
        id: "inst2-text",
        text: "sharedword",
      });

      act(() => {
        api1!.updateScene({
          elements: [el1],
          appState: {
            openSidebar: { name: DEFAULT_SIDEBAR.name, tab: CANVAS_SEARCH_TAB },
          },
        });
        api2!.updateScene({
          elements: [el2],
          appState: {
            openSidebar: { name: DEFAULT_SIDEBAR.name, tab: CANVAS_SEARCH_TAB },
          },
        });
      });

      const input1 = container.querySelector<HTMLInputElement>(
        `[data-testid="inst-1"] .${CLASSES.SEARCH_MENU_INPUT_WRAPPER} input`,
      )!;
      const input2 = container.querySelector<HTMLInputElement>(
        `[data-testid="inst-2"] .${CLASSES.SEARCH_MENU_INPUT_WRAPPER} input`,
      )!;
      expect(input1).not.toBeNull();
      expect(input2).not.toBeNull();

      // Clear any persisted search query before testing concurrent debounces
      updateTextEditor(input1, "");
      await waitFor(() => {
        expect(api1!.getAppState().searchMatches).toBeNull();
        expect(api2!.getAppState().searchMatches).toBeNull();
      });

      // Trigger searches in both instances within the same 350ms debounce window
      act(() => {
        updateTextEditor(input1, "sharedword");
        updateTextEditor(input2, "sharedword");
      });

      await waitFor(() => {
        expect(api1!.getAppState().searchMatches?.matches).toHaveLength(1);
        expect(api2!.getAppState().searchMatches?.matches).toHaveLength(1);
      });
    });

    it("computes unshifted highlight offsets for repeated substrings across wrapped and explicit lines", async () => {
      const explicitMultiline = API.createElement({
        type: "text",
        id: "s109-foobar",
        text: "foobar\nfoo",
        x: 0,
        y: 0,
      });
      const wrappedRepeated = API.createElement({
        type: "text",
        id: "s109-wrapped",
        text: "",
        x: 0,
        y: 120,
      });

      API.setElements([explicitMultiline, wrappedRepeated]);
      API.updateElement(h.elements[0] as ExcalidrawTextElement, {
        text: "foobar\nfoo",
        originalText: "foobar\nfoo",
        textAlign: "left",
      });
      API.updateElement(h.elements[1] as ExcalidrawTextElement, {
        text: "hello world\nhello",
        originalText: "hello world hello",
        textAlign: "left",
      });

      Keyboard.withModifierKeys({ ctrl: true }, () => {
        Keyboard.keyPress(KEYS.F);
      });
      const searchInput = await querySearchInput();

      updateTextEditor(searchInput, "foo");
      await waitFor(() => {
        expect(h.app.state.searchMatches?.matches).toHaveLength(2);
      });

      const [firstFoo, secondFoo] = h.app.state.searchMatches!.matches;
      expect(firstFoo.matchedLines).toHaveLength(1);
      expect(secondFoo.matchedLines).toHaveLength(1);
      expect(firstFoo.matchedLines[0].offsetX).toBe(0);
      // Second "foo" starts at column 0 of line 2 and matches all 3 chars (not shifted to "oo")
      expect(secondFoo.matchedLines[0].offsetX).toBe(0);
      expect(secondFoo.matchedLines[0].width).toBe(
        firstFoo.matchedLines[0].width,
      );
      expect(secondFoo.matchedLines[0].offsetY).toBeGreaterThan(
        firstFoo.matchedLines[0].offsetY,
      );

      updateTextEditor(searchInput, "hello");
      await waitFor(() => {
        expect(h.app.state.searchMatches?.matches).toHaveLength(2);
      });

      const [firstHello, secondHello] = h.app.state.searchMatches!.matches;
      expect(firstHello.matchedLines).toHaveLength(1);
      expect(secondHello.matchedLines).toHaveLength(1);
      expect(firstHello.matchedLines[0].offsetX).toBe(0);
      expect(secondHello.matchedLines[0].offsetX).toBe(0);
      expect(secondHello.matchedLines[0].width).toBe(
        firstHello.matchedLines[0].width,
      );
      expect(secondHello.matchedLines[0].offsetY).toBeGreaterThan(
        firstHello.matchedLines[0].offsetY,
      );
    });

    it("never leaks focusIndex = -1 when all matches are off-screen", async () => {
      const offscreen1 = API.createElement({
        type: "text",
        id: "s109-off-1",
        text: "offscreen one",
        x: 50000,
        y: 50000,
      });
      const offscreen2 = API.createElement({
        type: "text",
        id: "s109-off-2",
        text: "offscreen two",
        x: 50000,
        y: 50200,
      });
      API.setElements([offscreen1, offscreen2]);

      Keyboard.withModifierKeys({ ctrl: true }, () => {
        Keyboard.keyPress(KEYS.F);
      });
      const searchInput = await querySearchInput();

      updateTextEditor(searchInput, "offscreen");
      await waitFor(() => {
        expect(h.app.state.searchMatches?.matches).toHaveLength(2);
      });

      expect(editorJotaiStore.get(searchItemInFocusAtom)).toBeNull();
      expect(h.app.state.searchMatches?.focusedId).toBeNull();
      expect(h.app.state.searchMatches?.matches.every((m) => !m.focus)).toBe(
        true,
      );

      const countEl = h.app.excalidrawContainerValue.container?.querySelector(
        ".layer-ui__search-count",
      );
      expect(countEl?.textContent).not.toContain("-1");
      expect(countEl?.textContent).not.toContain("0 /");

      // Pressing ArrowUp when no item is focused (null) must focus index 0, not last item
      Keyboard.keyPress(KEYS.ARROW_UP, searchInput);
      expect(editorJotaiStore.get(searchItemInFocusAtom)).toBe(0);
    });

    it("clamps focusIndex within bounds and resets to null when matched elements are deleted", async () => {
      const t1 = API.createElement({
        type: "text",
        id: "s109-del-1",
        text: "needle one",
      });
      const t2 = API.createElement({
        type: "text",
        id: "s109-del-2",
        text: "needle two",
      });
      const t3 = API.createElement({
        type: "text",
        id: "s109-del-3",
        text: "needle three",
      });
      API.setElements([t1, t2, t3]);

      Keyboard.withModifierKeys({ ctrl: true }, () => {
        Keyboard.keyPress(KEYS.F);
      });
      const searchInput = await querySearchInput();

      updateTextEditor(searchInput, "needle");
      await waitFor(() => {
        expect(h.app.state.searchMatches?.matches).toHaveLength(3);
        expect(editorJotaiStore.get(searchItemInFocusAtom)).toBe(0);
      });

      // Navigate to the 3rd match (focusIndex = 2 -> "3 / 3 results")
      Keyboard.keyPress(KEYS.ENTER, searchInput);
      Keyboard.keyPress(KEYS.ENTER, searchInput);
      expect(editorJotaiStore.get(searchItemInFocusAtom)).toBe(2);

      // Delete two of the three matched elements while SearchMenu remains open
      API.setElements([t1]);

      await waitFor(() => {
        expect(h.app.state.searchMatches?.matches).toHaveLength(1);
        expect(editorJotaiStore.get(searchItemInFocusAtom)).toBe(0);
      });

      const countEl = h.app.excalidrawContainerValue.container?.querySelector(
        ".layer-ui__search-count",
      );
      expect(countEl?.textContent).toContain("1 / 1");
      expect(h.app.state.searchMatches?.focusedId).toBe(t1.id);
      expect(h.app.state.searchMatches?.matches[0].focus).toBe(true);

      // Delete the final matched element -> focusIndex resets to null
      API.setElements([]);

      await waitFor(() => {
        expect(h.app.state.searchMatches).toBeNull();
        expect(editorJotaiStore.get(searchItemInFocusAtom)).toBeNull();
      });
    });
  });
});
