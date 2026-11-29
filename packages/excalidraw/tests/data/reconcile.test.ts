import { syncInvalidIndices } from "@excalidraw/element";

import { randomInteger, cloneJSON } from "@excalidraw/common";

import type {
  ExcalidrawElement,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";

import {
  reconcileElements,
  shouldDiscardRemoteElement,
} from "../../data/reconcile";

import type { RemoteExcalidrawElement } from "../../data/reconcile";

import type { AppState } from "../../types";

type Id = string;
type ElementLike = {
  id: string;
  version: number;
  versionNonce: number;
  index: string;
};

type Cache = Record<string, ExcalidrawElement | undefined>;

const createElement = (opts: { uid: string } | ElementLike) => {
  let uid: string;
  let id: string;
  let version: number | null;
  let versionNonce: number | null = null;
  if ("uid" in opts) {
    const match = opts.uid.match(/^(\w+)(?::(\d+))?$/)!;
    id = match[1];
    version = match[2] ? parseInt(match[2]) : null;
    uid = version ? `${id}:${version}` : id;
  } else {
    ({ id, version, versionNonce } = opts);
    uid = id;
  }
  return {
    uid,
    id,
    version,
    versionNonce: versionNonce || randomInteger(),
  };
};

const idsToElements = (ids: (Id | ElementLike)[], cache: Cache = {}) => {
  return syncInvalidIndices(
    ids.reduce((acc, _uid) => {
      const { uid, id, version, versionNonce } = createElement(
        typeof _uid === "string" ? { uid: _uid } : _uid,
      );
      const cached = cache[uid];
      const elem = {
        id,
        version: version ?? 0,
        versionNonce,
        ...cached,
      } as ExcalidrawElement;
      // @ts-ignore
      cache[uid] = elem;
      acc.push(elem);
      return acc;
    }, [] as ExcalidrawElement[]),
  );
};

const test = <U extends `${string}:${"L" | "R"}`>(
  local: (Id | ElementLike)[],
  remote: (Id | ElementLike)[],
  target: U[],
) => {
  const cache: Cache = {};
  const _local = idsToElements(local, cache);
  const _remote = idsToElements(remote, cache);

  const reconciled = reconcileElements(
    cloneJSON(_local),
    cloneJSON(_remote) as RemoteExcalidrawElement[],
    {} as AppState,
  );

  const reconciledIds = reconciled.map((x) => x.id);
  const reconciledIndices = reconciled.map((x) => x.index);

  expect(target.length).toEqual(reconciled.length);
  expect(reconciledIndices.length).toEqual(
    new Set([...reconciledIndices]).size,
  ); // expect no duplicated indices
  assert.deepEqual(
    reconciledIds,
    target.map((uid) => {
      const [, id, source] = uid.match(/^(\w+):([LR])$/)!;
      const element = (source === "L" ? _local : _remote).find(
        (e) => e.id === id,
      )!;

      return element.id;
    }),
    "remote reconciliation",
  );

  // convergent reconciliation on the remote client
  try {
    assert.deepEqual(
      reconcileElements(
        cloneJSON(_remote),
        cloneJSON(_local as RemoteExcalidrawElement[]),
        {} as AppState,
      ).map((x) => x.id),
      reconciledIds,
      "convergent reconciliation",
    );
  } catch (error: any) {
    console.error("local original", _remote);
    console.error("remote original", _local);
    throw error;
  }

  // bidirectional re-reconciliation on remote client
  try {
    assert.deepEqual(
      reconcileElements(
        cloneJSON(_remote),
        cloneJSON(reconciled as unknown as RemoteExcalidrawElement[]),
        {} as AppState,
      ).map((x) => x.id),
      reconciledIds,
      "local re-reconciliation",
    );
  } catch (error: any) {
    console.error("local original", _remote);
    console.error("remote reconciled", reconciled);
    throw error;
  }
};

describe("elements reconciliation", () => {
  it("reconcileElements()", () => {
    // -------------------------------------------------------------------------
    //
    // in following tests, we pass:
    //  (1) an array of local elements and their version (:1, :2...)
    //  (2) an array of remote elements and their version (:1, :2...)
    //  (3) expected reconciled elements
    //
    // in the reconciled array:
    //  :L means local element was resolved
    //  :R means remote element was resolved
    //
    // if versions are missing, it defaults to version 0
    // -------------------------------------------------------------------------

    test(["A:1", "B:1", "C:1"], ["B:2"], ["A:L", "B:R", "C:L"]);
    test(["A:1", "B:1", "C"], ["B:2", "A:2"], ["B:R", "A:R", "C:L"]);
    test(["A:2", "B:1", "C"], ["B:2", "A:1"], ["A:L", "B:R", "C:L"]);
    test(["A:1", "C:1"], ["B:1"], ["A:L", "B:R", "C:L"]);
    test(["A", "B"], ["A:1"], ["A:R", "B:L"]);
    test(["A"], ["A", "B"], ["A:L", "B:R"]);
    test(["A"], ["A:1", "B"], ["A:R", "B:R"]);
    test(["A:2"], ["A:1", "B"], ["A:L", "B:R"]);
    test(["A:2"], ["B", "A:1"], ["A:L", "B:R"]);
    test(["A:1"], ["B", "A:2"], ["B:R", "A:R"]);
    test(["A"], ["A:1"], ["A:R"]);
    test(["A", "B:1", "D"], ["B", "C:2", "A"], ["C:R", "A:R", "B:L", "D:L"]);

    // some of the following tests are kinda arbitrary and they're less
    // likely to happen in real-world cases
    test(["A", "B"], ["B:1", "A:1"], ["B:R", "A:R"]);
    test(["A:2", "B:2"], ["B:1", "A:1"], ["A:L", "B:L"]);
    test(["A", "B", "C"], ["A", "B:2", "G", "C"], ["A:L", "B:R", "G:R", "C:L"]);
    test(["A", "B", "C"], ["A", "B:2", "G"], ["A:R", "B:R", "C:L", "G:R"]);
    test(
      ["A:2", "B:2", "C"],
      ["D", "B:1", "A:3"],
      ["D:R", "B:L", "A:R", "C:L"],
    );
    test(
      ["A:2", "B:2", "C"],
      ["D", "B:2", "A:3", "C"],
      ["D:R", "B:L", "A:R", "C:L"],
    );
    test(
      ["A", "B", "C", "D", "E", "F"],
      ["A", "B:2", "X", "E:2", "F", "Y"],
      ["A:L", "B:R", "X:R", "C:L", "E:R", "D:L", "F:L", "Y:R"],
    );

    // fractional elements (previously annotated)
    test(
      ["A", "B", "C"],
      ["A", "B", "X", "Y", "Z"],
      ["A:R", "B:R", "C:L", "X:R", "Y:R", "Z:R"],
    );

    test(["A"], ["X", "Y"], ["A:L", "X:R", "Y:R"]);
    test(["A"], ["X", "Y", "Z"], ["A:L", "X:R", "Y:R", "Z:R"]);
    test(["A", "B"], ["C", "D", "F"], ["A:L", "C:R", "B:L", "D:R", "F:R"]);

    test(
      ["A", "B", "C", "D"],
      ["C:1", "B", "D:1"],
      ["A:L", "C:R", "B:L", "D:R"],
    );
    test(
      ["A", "B", "C"],
      ["X", "A", "Y", "B", "Z"],
      ["X:R", "A:R", "Y:R", "B:L", "C:L", "Z:R"],
    );
    test(
      ["B", "A", "C"],
      ["X", "A", "Y", "B", "Z"],
      ["X:R", "A:R", "C:L", "Y:R", "B:R", "Z:R"],
    );
    test(["A", "B"], ["A", "X", "Y"], ["A:R", "B:L", "X:R", "Y:R"]);
    test(
      ["A", "B", "C", "D", "E"],
      ["A", "X", "C", "Y", "D", "Z"],
      ["A:R", "B:L", "X:R", "C:R", "Y:R", "D:R", "E:L", "Z:R"],
    );
    test(
      ["X", "Y", "Z"],
      ["A", "B", "C"],
      ["A:R", "X:L", "B:R", "Y:L", "C:R", "Z:L"],
    );
    test(
      ["X", "Y", "Z"],
      ["A", "B", "C", "X", "D", "Y", "Z"],
      ["A:R", "B:R", "C:R", "X:L", "D:R", "Y:L", "Z:L"],
    );
    test(
      ["A", "B", "C", "D", "E"],
      ["C", "X", "A", "Y", "D", "E:1"],
      ["B:L", "C:L", "X:R", "A:R", "Y:R", "D:R", "E:R"],
    );
    test(
      ["C:1", "B", "D:1"],
      ["A", "B", "C:1", "D:1"],
      ["A:R", "B:R", "C:R", "D:R"],
    );

    test(
      ["C:1", "B", "D:1"],
      ["A", "B", "C:2", "D:1"],
      ["A:R", "B:L", "C:R", "D:L"],
    );

    test(
      ["A", "B", "C", "D"],
      ["A", "C:1", "B", "D:1"],
      ["A:L", "C:R", "B:L", "D:R"],
    );

    test(
      ["A", "B", "C", "D"],
      ["C", "X", "B", "Y", "A", "Z"],
      ["C:R", "D:L", "X:R", "B:R", "Y:R", "A:R", "Z:R"],
    );

    test(
      ["A", "B", "C", "D"],
      ["A", "B:1", "C:1"],
      ["A:R", "B:R", "C:R", "D:L"],
    );

    test(
      ["A", "B", "C", "D"],
      ["A", "C:1", "B:1"],
      ["A:R", "C:R", "B:R", "D:L"],
    );

    test(
      ["A", "B", "C", "D"],
      ["A", "C:1", "B", "D:1"],
      ["A:R", "C:R", "B:R", "D:R"],
    );

    test(["A:1", "B:1", "C"], ["B:2"], ["A:L", "B:R", "C:L"]);
    test(["A:1", "B:1", "C"], ["B:2", "C:2"], ["A:L", "B:R", "C:R"]);
    test(["A", "B"], ["A", "C", "B", "D"], ["A:R", "C:R", "B:R", "D:R"]);
    test(["A", "B"], ["B", "C", "D"], ["A:L", "B:R", "C:R", "D:R"]);
    test(["A", "B"], ["C", "D"], ["A:L", "C:R", "B:L", "D:R"]);
    test(["A", "B"], ["A", "B:1"], ["A:L", "B:R"]);
    test(["A:2", "B"], ["A", "B:1"], ["A:L", "B:R"]);
    test(["A:2", "B:2"], ["B:1"], ["A:L", "B:L"]);
    test(["A:2", "B:2"], ["B:1", "C"], ["A:L", "B:L", "C:R"]);
    test(["A:2", "B:2"], ["A", "C", "B:1"], ["A:L", "B:L", "C:R"]);

    // concurrent convergency
    test(["A", "B", "C"], ["A", "B", "D"], ["A:R", "B:R", "C:L", "D:R"]);
    test(["A", "B", "E"], ["A", "B", "D"], ["A:R", "B:R", "D:R", "E:L"]);
    test(
      ["A", "B", "C"],
      ["A", "B", "D", "E"],
      ["A:R", "B:R", "C:L", "D:R", "E:R"],
    );
    test(
      ["A", "B", "E"],
      ["A", "B", "D", "C"],
      ["A:R", "B:R", "D:R", "E:L", "C:R"],
    );
    test(["A", "B"], ["B", "D"], ["A:L", "B:R", "D:R"]);
    test(["C", "A", "B"], ["C", "B", "D"], ["C:R", "A:L", "B:R", "D:R"]);
  });

  it("takes a newer remote copy of the text being edited", () => {
    // the editor holds the draft and writes it on top (see textWysiwyg):
    // discarded here, the copy isn't sent again and the clients diverge
    const [local] = idsToElements(["A:1"]);
    const [remote] = idsToElements(["A:2"]);
    const reconciled = reconcileElements(
      [local] as OrderedExcalidrawElement[],
      [remote] as RemoteExcalidrawElement[],
      { editingTextElement: local } as unknown as AppState,
    );
    expect(reconciled).toEqual([remote]);
    expect(reconciled[0]).not.toBe(local);
  });

  it("test identical elements reconciliation", () => {
    const testIdentical = (
      local: ElementLike[],
      remote: ElementLike[],
      expected: Id[],
    ) => {
      const ret = reconcileElements(
        local as unknown as OrderedExcalidrawElement[],
        remote as unknown as RemoteExcalidrawElement[],
        {} as AppState,
      );

      if (new Set(ret.map((x) => x.id)).size !== ret.length) {
        throw new Error("reconcileElements: duplicate elements found");
      }

      assert.deepEqual(
        ret.map((x) => x.id),
        expected,
      );
    };

    // identical id/version/versionNonce/index
    // -------------------------------------------------------------------------

    testIdentical(
      [{ id: "A", version: 1, versionNonce: 1, index: "a0" }],
      [{ id: "A", version: 1, versionNonce: 1, index: "a0" }],
      ["A"],
    );
    testIdentical(
      [
        { id: "A", version: 1, versionNonce: 1, index: "a0" },
        { id: "B", version: 1, versionNonce: 1, index: "a0" },
      ],
      [
        { id: "B", version: 1, versionNonce: 1, index: "a0" },
        { id: "A", version: 1, versionNonce: 1, index: "a0" },
      ],
      ["A", "B"],
    );

    // actually identical (arrays and element objects)
    // -------------------------------------------------------------------------

    const elements1 = [
      {
        id: "A",
        version: 1,
        versionNonce: 1,
        index: "a0",
      },
      {
        id: "B",
        version: 1,
        versionNonce: 1,
        index: "a0",
      },
    ];

    testIdentical(elements1, elements1, ["A", "B"]);
    testIdentical(elements1, elements1.slice(), ["A", "B"]);
    testIdentical(elements1.slice(), elements1, ["A", "B"]);
    testIdentical(elements1.slice(), elements1.slice(), ["A", "B"]);

    const el1 = {
      id: "A",
      version: 1,
      versionNonce: 1,
      index: "a0",
    };
    const el2 = {
      id: "B",
      version: 1,
      versionNonce: 1,
      index: "a0",
    };
    testIdentical([el1, el2], [el2, el1], ["A", "B"]);
  });

  describe("active-gesture protection and non-finite version/versionNonce hardening", () => {
    const makeOrderedElement = (
      id: string,
      version: number,
      versionNonce: number,
      index: string,
      extra?: Partial<OrderedExcalidrawElement> & {
        containerId?: string | null;
      },
    ): OrderedExcalidrawElement =>
      ({
        id,
        type: extra?.containerId ? "text" : "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 60,
        angle: 0,
        strokeColor: "#1e1e1e",
        backgroundColor: "transparent",
        fillStyle: "solid",
        strokeWidth: 2,
        strokeStyle: "solid",
        roughness: 1,
        opacity: 100,
        groupIds: [],
        frameId: null,
        index,
        roundness: null,
        seed: 1,
        version,
        versionNonce,
        isDeleted: false,
        boundElements: null,
        updated: 1,
        link: null,
        locked: false,
        ...extra,
      } as unknown as OrderedExcalidrawElement);

    it("protects multiElement, resizingElement (+ bound label), active cropping, and active linear/focus drag while allowing idle edit states to accept newer remote updates", () => {
      const localLine = makeOrderedElement("L1", 1, 10, "a0", {
        type: "line",
      });
      const remoteLine = makeOrderedElement("L1", 5, 20, "a0", {
        type: "line",
      }) as RemoteExcalidrawElement;
      const localLabel = makeOrderedElement("T1", 1, 11, "a1", {
        containerId: "L1",
      });
      const remoteLabel = makeOrderedElement("T1", 5, 21, "a1", {
        containerId: "L1",
      }) as RemoteExcalidrawElement;
      const localOther = makeOrderedElement("O1", 1, 12, "a2");
      const remoteOther = makeOrderedElement(
        "O1",
        5,
        22,
        "a2",
      ) as RemoteExcalidrawElement;

      // 1. multiElement protects L1 but not unrelated O1
      const multiState = {
        multiElement: localLine,
      } as unknown as AppState;
      expect(
        shouldDiscardRemoteElement(multiState, localLine, remoteLine),
      ).toBe(true);
      expect(
        shouldDiscardRemoteElement(multiState, localOther, remoteOther),
      ).toBe(false);

      // 2. resizingElement protects both container and its bound label
      const resizingState = {
        resizingElement: localLine,
      } as unknown as AppState;
      expect(
        shouldDiscardRemoteElement(resizingState, localLine, remoteLine),
      ).toBe(true);
      expect(
        shouldDiscardRemoteElement(resizingState, localLabel, remoteLabel),
      ).toBe(true);
      expect(
        shouldDiscardRemoteElement(resizingState, localOther, remoteOther),
      ).toBe(false);

      // 3. Image crop: active isCropping blocks remote; idle croppingElementId allows remote
      const localImg = makeOrderedElement("IMG1", 1, 13, "a3", {
        type: "image",
      });
      const remoteImg = makeOrderedElement("IMG1", 5, 23, "a3", {
        type: "image",
      }) as RemoteExcalidrawElement;
      expect(
        shouldDiscardRemoteElement(
          {
            croppingElementId: "IMG1",
            isCropping: true,
          } as unknown as AppState,
          localImg,
          remoteImg,
        ),
      ).toBe(true);
      expect(
        shouldDiscardRemoteElement(
          {
            croppingElementId: "IMG1",
            isCropping: false,
          } as unknown as AppState,
          localImg,
          remoteImg,
        ),
      ).toBe(false);

      // 4. Linear editor: isDragging / draggedFocusPointBinding protect arrow & bound label;
      //    idle edit mode (isEditing: true, isDragging: false, draggedFocusPointBinding: null) allows remote
      const draggingLinearState = {
        selectedLinearElement: {
          elementId: "L1",
          isEditing: true,
          isDragging: true,
          draggedFocusPointBinding: null,
        },
      } as unknown as AppState;
      expect(
        shouldDiscardRemoteElement(draggingLinearState, localLine, remoteLine),
      ).toBe(true);
      expect(
        shouldDiscardRemoteElement(
          draggingLinearState,
          localLabel,
          remoteLabel,
        ),
      ).toBe(true);
      expect(
        shouldDiscardRemoteElement(
          draggingLinearState,
          localOther,
          remoteOther,
        ),
      ).toBe(false);

      for (const bindingEnd of ["start", "end"] as const) {
        const focusDragState = {
          selectedLinearElement: {
            elementId: "L1",
            isEditing: false,
            isDragging: false,
            draggedFocusPointBinding: bindingEnd,
          },
        } as unknown as AppState;
        expect(
          shouldDiscardRemoteElement(focusDragState, localLine, remoteLine),
        ).toBe(true);
        expect(
          shouldDiscardRemoteElement(focusDragState, localLabel, remoteLabel),
        ).toBe(true);
      }

      const idleLinearState = {
        selectedLinearElement: {
          elementId: "L1",
          isEditing: true,
          isDragging: false,
          draggedFocusPointBinding: null,
        },
      } as unknown as AppState;
      expect(
        shouldDiscardRemoteElement(idleLinearState, localLine, remoteLine),
      ).toBe(false);
      expect(
        shouldDiscardRemoteElement(idleLinearState, localLabel, remoteLabel),
      ).toBe(false);
    });

    it("protects multi-selected elements, bound labels, and dragged frame children during drag/resize/rotate without blocking unrelated or non-dragged frame children", () => {
      const localFrame = makeOrderedElement("F1", 1, 10, "a0", {
        type: "frame",
      });
      const remoteFrame = makeOrderedElement("F1", 4, 20, "a0", {
        type: "frame",
      }) as RemoteExcalidrawElement;
      const localChild = makeOrderedElement("C1", 1, 11, "a1", {
        frameId: "F1",
      });
      const remoteChild = makeOrderedElement("C1", 4, 21, "a1", {
        frameId: "F1",
      }) as RemoteExcalidrawElement;
      const localBox = makeOrderedElement("B1", 1, 12, "a2");
      const remoteBox = makeOrderedElement(
        "B1",
        4,
        22,
        "a2",
      ) as RemoteExcalidrawElement;
      const localBoxLabel = makeOrderedElement("T1", 1, 13, "a3", {
        containerId: "B1",
      });
      const remoteBoxLabel = makeOrderedElement("T1", 4, 23, "a3", {
        containerId: "B1",
      }) as RemoteExcalidrawElement;
      const localUnselected = makeOrderedElement("U1", 1, 14, "a4");
      const remoteUnselected = makeOrderedElement(
        "U1",
        4,
        24,
        "a4",
      ) as RemoteExcalidrawElement;

      const selectedElementIds = { F1: true as const, B1: true as const };

      // 1. Active drag protects selected frame, selected box, box label, AND frame child
      const dragState = {
        selectedElementsAreBeingDragged: true,
        selectedElementIds,
      } as unknown as AppState;
      const reconciledDrag = reconcileElements(
        [localFrame, localChild, localBox, localBoxLabel, localUnselected],
        [remoteFrame, remoteChild, remoteBox, remoteBoxLabel, remoteUnselected],
        dragState,
      );
      expect(reconciledDrag.find((e) => e.id === "F1")).toBe(localFrame);
      expect(reconciledDrag.find((e) => e.id === "C1")).toBe(localChild);
      expect(reconciledDrag.find((e) => e.id === "B1")).toBe(localBox);
      expect(reconciledDrag.find((e) => e.id === "T1")).toBe(localBoxLabel);
      expect(reconciledDrag.find((e) => e.id === "U1")).toBe(remoteUnselected);

      // 2. Multi-select resize/rotate (resizingElement: null) protects selected elements & their bound labels,
      //    while letting remote updates apply to unselected elements and non-moving frame children
      for (const flag of ["isResizing", "isRotating"] as const) {
        const transformState = {
          resizingElement: null,
          [flag]: true,
          selectedElementIds,
        } as unknown as AppState;
        expect(
          shouldDiscardRemoteElement(transformState, localBox, remoteBox),
        ).toBe(true);
        expect(
          shouldDiscardRemoteElement(
            transformState,
            localBoxLabel,
            remoteBoxLabel,
          ),
        ).toBe(true);
        expect(
          shouldDiscardRemoteElement(transformState, localChild, remoteChild),
        ).toBe(false);
        expect(
          shouldDiscardRemoteElement(
            transformState,
            localUnselected,
            remoteUnselected,
          ),
        ).toBe(false);
      }
    });

    it("discards remote elements with NaN/Infinity/undefined version or versionNonce over valid local and lets valid remote heal corrupted local", () => {
      const emptyState = {} as AppState;
      const validLocal = makeOrderedElement("A", 5, 42, "a0");

      for (const badVersion of [
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        undefined as unknown as number,
      ]) {
        const badRemote = makeOrderedElement(
          "A",
          badVersion,
          1,
          "a0",
        ) as RemoteExcalidrawElement;
        expect(
          shouldDiscardRemoteElement(emptyState, validLocal, badRemote),
        ).toBe(true);
        const reconciled = reconcileElements(
          [validLocal],
          [badRemote],
          emptyState,
        );
        expect(reconciled).toHaveLength(1);
        expect(reconciled[0]).toBe(validLocal);
      }

      for (const badNonce of [
        Number.NaN,
        Number.POSITIVE_INFINITY,
        undefined as unknown as number,
      ]) {
        for (const remoteVersion of [5, 6]) {
          const badNonceRemote = makeOrderedElement(
            "A",
            remoteVersion,
            badNonce,
            "a0",
          ) as RemoteExcalidrawElement;
          expect(
            shouldDiscardRemoteElement(emptyState, validLocal, badNonceRemote),
          ).toBe(true);
          const reconciled = reconcileElements(
            [validLocal],
            [badNonceRemote],
            emptyState,
          );
          expect(reconciled).toHaveLength(1);
          expect(reconciled[0]).toBe(validLocal);
        }
      }

      // Valid remote heals corrupted local version or versionNonce (even when corrupted local has higher version!)
      const corruptedVersionLocal = makeOrderedElement(
        "A",
        Number.NaN,
        1,
        "a0",
      );
      const validRemote = makeOrderedElement(
        "A",
        2,
        99,
        "a0",
      ) as RemoteExcalidrawElement;
      expect(
        shouldDiscardRemoteElement(
          emptyState,
          corruptedVersionLocal,
          validRemote,
        ),
      ).toBe(false);

      const corruptedNonceLocal = makeOrderedElement("A", 5, Number.NaN, "a0");
      const validTieRemote = makeOrderedElement(
        "A",
        5,
        99,
        "a0",
      ) as RemoteExcalidrawElement;
      expect(
        shouldDiscardRemoteElement(
          emptyState,
          corruptedNonceLocal,
          validTieRemote,
        ),
      ).toBe(false);

      const corruptedHigherVersionLocal = makeOrderedElement(
        "A",
        6,
        Number.NaN,
        "a0",
      );
      const validLowerRemote = makeOrderedElement(
        "A",
        5,
        42,
        "a0",
      ) as RemoteExcalidrawElement;
      expect(
        shouldDiscardRemoteElement(
          emptyState,
          corruptedHigherVersionLocal,
          validLowerRemote,
        ),
      ).toBe(false);
      // Convergent in both directions
      expect(
        reconcileElements(
          [corruptedHigherVersionLocal],
          [validLowerRemote],
          emptyState,
        )[0],
      ).toBe(validLowerRemote);
      expect(
        reconcileElements(
          [validLowerRemote],
          [corruptedHigherVersionLocal as RemoteExcalidrawElement],
          emptyState,
        )[0],
      ).toBe(validLowerRemote);

      // Both non-finite nonces keep local deterministically instead of NaN <= NaN === false
      const bothBadRemote = makeOrderedElement(
        "A",
        5,
        Number.NaN,
        "a0",
      ) as RemoteExcalidrawElement;
      expect(
        shouldDiscardRemoteElement(
          emptyState,
          corruptedNonceLocal,
          bothBadRemote,
        ),
      ).toBe(true);
    });
  });
});
