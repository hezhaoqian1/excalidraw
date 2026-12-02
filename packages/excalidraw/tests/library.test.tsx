import { act, queryByTestId } from "@testing-library/react";
import React from "react";
import { vi } from "vitest";

import { KEYS, MIME_TYPES, ORIG_ID } from "@excalidraw/common";

import { getCommonBoundingBox } from "@excalidraw/element";

import type {
  ExcalidrawGenericElement,
  NonDeleted,
} from "@excalidraw/element/types";

import { parseLibraryJSON } from "../data/blob";
import { serializeLibraryAsJSON } from "../data/json";
import {
  distributeLibraryItemsOnSquareGrid,
  useHandleLibrary,
} from "../data/library";
import { t } from "../i18n";
import { Excalidraw } from "../index";

import { API } from "./helpers/api";
import { UI } from "./helpers/ui";
import { fireEvent, render, waitFor } from "./test-utils";

import type {
  ExcalidrawImperativeAPI,
  LibraryItem,
  LibraryItems,
} from "../types";

const { h } = window;

const libraryJSONPromise = API.readFile(
  "./fixtures/fixture_library.excalidrawlib",
  "utf8",
);

const mockLibraryFilePromise = new Promise<Blob>(async (resolve, reject) => {
  try {
    resolve(
      new Blob([await libraryJSONPromise], { type: MIME_TYPES.excalidrawlib }),
    );
  } catch (error) {
    reject(error);
  }
});

vi.mock("../data/filesystem.ts", async (importOriginal) => {
  const module = await importOriginal();
  return {
    __esmodule: true,
    //@ts-ignore
    ...module,
    fileOpen: vi.fn(() => mockLibraryFilePromise),
  };
});

describe("library items inserting", () => {
  beforeEach(async () => {
    const rectangle = API.createElement({
      id: "rectangle1",
      type: "rectangle",
      boundElements: [
        { type: "text", id: "text1" },
        { type: "arrow", id: "arrow1" },
      ],
    });
    const text = API.createElement({
      id: "text1",
      type: "text",
      text: "ola",
      containerId: "rectangle1",
    });
    const arrow = API.createElement({
      id: "arrow1",
      type: "arrow",
      endBinding: {
        elementId: "rectangle1",
        fixedPoint: [0.5, 1],
        mode: "orbit",
      },
    });

    const libraryItems: LibraryItems = [
      {
        id: "libraryItem_id0",
        status: "unpublished",
        elements: [rectangle, text, arrow],
        created: 0,
        name: "test",
      },
    ];

    await render(<Excalidraw initialData={{ libraryItems }} />);
  });

  afterEach(async () => {
    await act(() => {
      return h.app.library.resetLibrary();
    });
  });

  it("should regenerate ids but retain bindings on library insert", async () => {
    const libraryItems = await h.app.library.getLatestLibrary();

    expect(libraryItems.length).toBe(1);

    await API.drop([
      {
        kind: "string",
        value: JSON.stringify({
          itemIds: [libraryItems[0].id],
        }),
        type: MIME_TYPES.excalidrawlibIds,
      },
    ]);

    await waitFor(() => {
      const rectangle = h.elements.find((e) => e.type === "rectangle")!;
      const text = h.elements.find((e) => e.type === "text")!;
      const arrow = h.elements.find((e) => e.type === "arrow")!;
      expect(h.elements).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: "rectangle",
            id: expect.not.stringMatching("rectangle1"),
            boundElements: expect.arrayContaining([
              { type: "text", id: text.id },
              { type: "arrow", id: arrow.id },
            ]),
          }),
          expect.objectContaining({
            type: "text",
            id: expect.not.stringMatching("text1"),
            containerId: rectangle.id,
          }),
          expect.objectContaining({
            type: "arrow",
            id: expect.not.stringMatching("arrow1"),
            endBinding: expect.objectContaining({
              elementId: rectangle.id,
            }),
          }),
        ]),
      );
    });
  });
});

describe("library", () => {
  beforeEach(async () => {
    await render(<Excalidraw />);
    await act(() => {
      return h.app.library.resetLibrary();
    });
  });

  it("import library via drag&drop", async () => {
    expect(await h.app.library.getLatestLibrary()).toEqual([]);
    await API.drop([
      {
        kind: "file",
        type: MIME_TYPES.excalidrawlib,
        file: await API.loadFile("./fixtures/fixture_library.excalidrawlib"),
      },
    ]);
    await waitFor(async () => {
      expect(await h.app.library.getLatestLibrary()).toEqual([
        {
          status: "unpublished",
          elements: [expect.objectContaining({ id: "A" })],
          id: expect.any(String),
          created: expect.any(Number),
        },
      ]);
    });
  });

  // NOTE: mocked to test logic, not actual drag&drop via UI
  it("drop library item onto canvas", async () => {
    expect(h.elements).toEqual([]);
    const libraryItems = parseLibraryJSON(await libraryJSONPromise);
    await API.drop([
      {
        kind: "string",
        value: serializeLibraryAsJSON(libraryItems),
        type: MIME_TYPES.excalidrawlib,
      },
    ]);
    await waitFor(() => {
      expect(h.elements).toEqual([expect.objectContaining({ [ORIG_ID]: "A" })]);
    });
  });

  it("should fix duplicate ids between items on insert", async () => {
    // note, we're not testing for duplicate group ids and such because
    // deduplication of that happens upstream in the library component
    // which would be very hard to orchestrate in this test

    const elem1 = API.createElement({
      id: "elem1",
      type: "rectangle",
    });
    const item1: LibraryItem = {
      id: "item1",
      status: "published",
      elements: [elem1],
      created: 1,
    };

    await API.drop([
      {
        kind: "string",
        value: serializeLibraryAsJSON([item1, item1]),
        type: MIME_TYPES.excalidrawlib,
      },
    ]);

    await waitFor(() => {
      expect(h.elements).toEqual([
        expect.objectContaining({
          [ORIG_ID]: "elem1",
        }),
        expect.objectContaining({
          id: expect.not.stringMatching(/^elem1$/),
          [ORIG_ID]: expect.not.stringMatching(/^\w+$/),
        }),
      ]);
    });
  });

  it("inserting library item should revert to selection tool", async () => {
    UI.clickTool("rectangle");
    expect(h.elements).toEqual([]);
    const libraryItems = parseLibraryJSON(await libraryJSONPromise);
    await API.drop([
      {
        kind: "string",
        value: serializeLibraryAsJSON(libraryItems),
        type: MIME_TYPES.excalidrawlib,
      },
    ]);
    await waitFor(() => {
      expect(h.elements).toEqual([expect.objectContaining({ [ORIG_ID]: "A" })]);
    });
    // this has a high flake
    // expect(h.state.activeTool.type).toBe("selection");
  });
});

describe("library menu", () => {
  it("should load library from file picker", async () => {
    const { container } = await render(<Excalidraw />);

    const latestLibrary = await h.app.library.getLatestLibrary();
    expect(latestLibrary.length).toBe(0);

    const libraryButton = container.querySelector(".sidebar-trigger");

    fireEvent.click(libraryButton!);
    fireEvent.click(
      queryByTestId(
        container.querySelector(".layer-ui__library")!,
        "dropdown-menu-button",
      )!,
    );
    fireEvent.click(queryByTestId(container, "lib-dropdown--load")!);

    const libraryItems = parseLibraryJSON(await libraryJSONPromise);

    await waitFor(async () => {
      const latestLibrary = await h.app.library.getLatestLibrary();
      expect(latestLibrary.length).toBeGreaterThan(0);
      expect(latestLibrary.length).toBe(libraryItems.length);
      const { versionNonce, ...strippedElement } = libraryItems[0]?.elements[0]; // stripped due to mutations
      expect(latestLibrary[0].elements).toEqual([
        expect.objectContaining(strippedElement),
      ]);
    });
  });
});

describe("library menu Escape (undocked sidebar)", () => {
  const openLibraryWithItems = async () => {
    const { container } = await render(<Excalidraw />);
    await act(() =>
      h.app.library.updateLibrary({
        libraryItems: ["wall", "door"].map((name) => ({
          id: name,
          name,
          status: "unpublished",
          created: 1,
          elements: [API.createElement({ type: "rectangle", id: name })],
        })),
        openLibraryMenu: true,
      }),
    );
    const searchInput = await waitFor(() => {
      const input = container.querySelector<HTMLInputElement>(
        ".library-menu-items-container__search input",
      );
      expect(input).not.toBeNull();
      return input!;
    });
    expect(h.state.openSidebar).not.toBe(null);
    return { container, searchInput };
  };

  it("should clear an active search instead of closing the sidebar", async () => {
    const { searchInput } = await openLibraryWithItems();

    fireEvent.change(searchInput, { target: { value: "wall" } });
    expect(searchInput.value).toBe("wall");

    fireEvent.keyDown(searchInput, { key: KEYS.ESCAPE });
    expect(h.state.openSidebar).not.toBe(null);
    expect(searchInput.value).toBe("");

    // with the search cleared, Escape closes the sidebar
    fireEvent.keyDown(searchInput, { key: KEYS.ESCAPE });
    expect(h.state.openSidebar).toBe(null);
  });

  it("should clear the item selection instead of closing the sidebar", async () => {
    const { container, searchInput } = await openLibraryWithItems();

    const itemDragger = await waitFor(() => {
      const dragger = container.querySelector(".library-unit__dragger");
      expect(dragger).not.toBeNull();
      return dragger!;
    });
    fireEvent.click(itemDragger, { shiftKey: true });
    await waitFor(() =>
      expect(container.querySelector(".library-unit--selected")).not.toBe(null),
    );

    fireEvent.keyDown(searchInput, { key: KEYS.ESCAPE });
    expect(container.querySelector(".library-unit--selected")).toBe(null);
    expect(h.state.openSidebar).not.toBe(null);
  });
});

describe("distributeLibraryItemsOnSquareGrid()", () => {
  it("should distribute items on a grid", async () => {
    const createLibraryItem = (
      elements: NonDeleted<ExcalidrawGenericElement>[],
    ): LibraryItem => {
      return {
        id: `id-${Date.now()}`,
        elements,
        status: "unpublished",
        created: Date.now(),
      };
    };

    const PADDING = 50;

    const el1 = API.createElement({
      id: "id1",
      width: 100,
      height: 100,
      x: 0,
      y: 0,
    });

    const el2 = API.createElement({
      id: "id2",
      width: 100,
      height: 80,
      x: -100,
      y: -50,
    });

    const el3 = API.createElement({
      id: "id3",
      width: 40,
      height: 50,
      x: -100,
      y: -50,
    });

    const el4 = API.createElement({
      id: "id4",
      width: 50,
      height: 50,
      x: 0,
      y: 0,
    });

    const el5 = API.createElement({
      id: "id5",
      width: 70,
      height: 100,
      x: 40,
      y: 0,
    });

    const libraryItems: LibraryItems = [
      createLibraryItem([el1]),
      createLibraryItem([el2]),
      createLibraryItem([el3]),
      createLibraryItem([el4, el5]),
    ];

    const distributed = distributeLibraryItemsOnSquareGrid(libraryItems);
    // assert the returned library items are flattened to elements
    expect(distributed.length).toEqual(
      libraryItems.map((x) => x.elements).flat().length,
    );
    expect(distributed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: el1.id,
          x: 0,
          y: 0,
        }),
        expect.objectContaining({
          id: el2.id,
          x:
            el1.width +
            PADDING +
            (getCommonBoundingBox([el4, el5]).width - el2.width) / 2,
          y: Math.abs(el1.height - el2.height) / 2,
        }),
        expect.objectContaining({
          id: el3.id,
          x: Math.abs(el1.width - el3.width) / 2,
          y:
            Math.max(el1.height, el2.height) +
            PADDING +
            Math.abs(el3.height - Math.max(el4.height, el5.height)) / 2,
        }),
        expect.objectContaining({
          id: el4.id,
          x: Math.max(el1.width, el2.width) + PADDING,
          y: Math.max(el1.height, el2.height) + PADDING,
        }),
        expect.objectContaining({
          id: el5.id,
          x: Math.max(el1.width, el2.width) + PADDING + Math.abs(el5.x - el4.x),
          y:
            Math.max(el1.height, el2.height) +
            PADDING +
            Math.abs(el5.y - el4.y),
        }),
      ]),
    );
  });
});

describe("Library queue poisoning, isolation, HTTP error handling & ownerWindow.confirm (#106)", () => {
  it("recovers from a rejected task in setLibrary/updateLibrary without poisoning subsequent queued tasks and always clones getLatestLibrary()", async () => {
    await render(<Excalidraw />);
    await act(() => h.app.library.resetLibrary());

    const validItem: LibraryItem = {
      id: "lib106-valid",
      name: "Valid Item",
      status: "unpublished",
      created: 1,
      elements: [API.createElement({ type: "rectangle", id: "lib106-rect" })],
    };

    let rejectTask1!: (err: Error) => void;
    const task1Source = new Promise<LibraryItems>((_, reject) => {
      rejectTask1 = reject;
    });

    // Enqueue Task 1 (will reject) and Task 2 (valid item) back-to-back while Task 1 is pending,
    // and call getLatestLibrary() while both are queued to verify it waits past Task 1's rejection
    // for Task 2's committed state.
    const task1 = h.app.library.updateLibrary({
      libraryItems: task1Source,
      merge: true,
    });
    const task2 = h.app.library.updateLibrary({
      libraryItems: [validItem],
      merge: true,
    });
    const latestAcrossFailureAndRecovery = h.app.library.getLatestLibrary();

    rejectTask1(new Error("task1 failed"));

    await expect(task1).rejects.toThrow("task1 failed");
    const task2Result = await task2;
    expect(task2Result).toHaveLength(1);
    expect(task2Result[0].id).toBe(validItem.id);

    const recoveredLatest = await latestAcrossFailureAndRecovery;
    expect(recoveredLatest).toHaveLength(1);
    expect(recoveredLatest[0].id).toBe(validItem.id);

    // Mutating updateLibrary() result must NOT corrupt internal state
    task2Result[0].name = "MUTATED_TASK2";

    // Enqueue a rejecting tail task and call getLatestLibrary() while it is pending:
    // getLatestLibrary() must still return a cloned copy (never raw internal reference!)
    let rejectTask3!: (err: Error) => void;
    const task3Source = new Promise<LibraryItems>((_, reject) => {
      rejectTask3 = reject;
    });
    const task3 = h.app.library.setLibrary(task3Source);
    const latestWhileRejecting = h.app.library.getLatestLibrary();
    rejectTask3(new Error("task3 failed"));

    await expect(task3).rejects.toThrow("task3 failed");
    const snapshot = await latestWhileRejecting;
    expect(snapshot).toHaveLength(1);
    expect(snapshot[0].name).toBe("Valid Item");

    // Mutating the returned snapshot must NOT corrupt Library internal state
    snapshot[0].name = "MUTATED";
    (snapshot as LibraryItem[]).push({
      ...validItem,
      id: "lib106-injected",
    });

    const fresh = await h.app.library.getLatestLibrary();
    expect(fresh).toHaveLength(1);
    expect(fresh[0].id).toBe(validItem.id);
    expect(fresh[0].name).toBe("Valid Item");
  });

  it("rejects HTTP 404 in importLibraryFromURL without parsing response blob and still loads persisted adapter library", async () => {
    const originalHash = window.location.hash;
    const persistedItem: LibraryItem = {
      id: "lib106-persisted",
      name: "Persisted",
      status: "published",
      created: 1,
      elements: [API.createElement({ type: "ellipse", id: "lib106-el" })],
    };
    const blobSpy = vi.fn().mockResolvedValue(new Blob(["<html>404</html>"]));
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 404,
      blob: blobSpy,
    } as unknown as Response);
    const consoleErrSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    window.history.replaceState(
      {},
      "",
      "#addLibrary=https%3A%2F%2Flibraries.excalidraw.com%2Fmissing.excalidrawlib",
    );

    const Host = () => {
      const [excalidrawAPI, setExcalidrawAPI] =
        React.useState<ExcalidrawImperativeAPI | null>(null);
      const adapter = React.useMemo(
        () => ({
          load: async () => ({ libraryItems: [persistedItem] }),
          save: async () => {},
        }),
        [],
      );
      useHandleLibrary({ excalidrawAPI, adapter });
      return <Excalidraw onExcalidrawAPI={setExcalidrawAPI} />;
    };

    try {
      await render(<Host />);

      await waitFor(() => {
        expect(fetchSpy).toHaveBeenCalledWith(
          "https://libraries.excalidraw.com/missing.excalidrawlib",
        );
        expect(h.state.errorMessage).toBe(t("alerts.couldNotLoadInvalidFile"));
      });
      expect(blobSpy).not.toHaveBeenCalled();

      // The failed URL import must NOT poison the queued adapter init load
      await waitFor(async () => {
        const items = await h.app.library.getLatestLibrary();
        expect(items.map((item) => item.id)).toContain(persistedItem.id);
      });
    } finally {
      fetchSpy.mockRestore();
      consoleErrSpy.mockRestore();
      window.history.replaceState({}, "", originalHash || "#");
    }
  });

  it("uses app.ownerWindow.confirm when updateLibrary is called with prompt: true", async () => {
    await render(<Excalidraw />);
    await act(() => h.app.library.resetLibrary());

    const item: LibraryItem = {
      id: "lib106-confirm",
      name: "Prompted",
      status: "unpublished",
      created: 1,
      elements: [API.createElement({ type: "rectangle", id: "lib106-c-rect" })],
    };

    const ownerConfirmSpy = vi.fn().mockReturnValue(true);
    const globalConfirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const ownerWindowProxy = new Proxy(h.app.ownerWindow, {
      get(target, prop, receiver) {
        if (prop === "confirm") {
          return ownerConfirmSpy;
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    const ownerWindowGetterSpy = vi
      .spyOn(h.app, "ownerWindow", "get")
      .mockReturnValue(ownerWindowProxy);

    try {
      const added = await act(() =>
        h.app.library.updateLibrary({
          libraryItems: [item],
          prompt: true,
        }),
      );
      expect(ownerConfirmSpy).toHaveBeenCalledTimes(1);
      expect(globalConfirmSpy).not.toHaveBeenCalled();
      expect(added).toHaveLength(1);
      expect(added[0].id).toBe(item.id);

      // When ownerWindow.confirm returns false, AbortError is swallowed without adding
      ownerConfirmSpy.mockReturnValue(false);
      const item2: LibraryItem = {
        ...item,
        id: "lib106-declined",
        elements: [
          API.createElement({ type: "ellipse", id: "lib106-declined-el" }),
        ],
      };
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const afterDecline = await act(() =>
          h.app.library.updateLibrary({
            libraryItems: [item2],
            prompt: true,
            merge: true,
          }),
        );
        expect(ownerConfirmSpy).toHaveBeenCalledTimes(2);
        expect(afterDecline.map((i) => i.id)).toEqual([item.id]);
        // Mutating the AbortError fallback result must NOT corrupt internal state
        afterDecline[0].name = "MUTATED_AFTER_ABORT";
        const intactAfterAbort = await h.app.library.getLatestLibrary();
        expect(intactAfterAbort[0].name).toBe("Prompted");
      } finally {
        warnSpy.mockRestore();
      }
    } finally {
      ownerWindowGetterSpy.mockRestore();
      globalConfirmSpy.mockRestore();
    }
  });
});
