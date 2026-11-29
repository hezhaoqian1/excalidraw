import {
  syncInvalidIndices,
  validateFractionalIndices,
} from "@excalidraw/element";

import { randomInteger, cloneJSON } from "@excalidraw/common";

import type {
  ExcalidrawArrowElement,
  ExcalidrawElement,
  ExcalidrawTextElement,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";
import type { Radians } from "@excalidraw/math";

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
      const localBox = makeOrderedElement("B1", 1, 12, "a2", {
        boundElements: [{ id: "T1", type: "text" }],
      });
      const remoteBox = makeOrderedElement("B1", 4, 22, "a2", {
        boundElements: [{ id: "T1", type: "text" }],
      }) as RemoteExcalidrawElement;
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

  describe("post-merge bound-text z-order and relational integrity repair", () => {
    const emptyState = {} as AppState;

    const makeElement = (
      id: string,
      version: number,
      versionNonce: number,
      index: string,
      extra?: Partial<OrderedExcalidrawElement> & {
        containerId?: string | null;
        baseFontSize?: number | null;
        startBinding?: ExcalidrawArrowElement["startBinding"];
        endBinding?: ExcalidrawArrowElement["endBinding"];
      },
    ): OrderedExcalidrawElement =>
      ({
        id,
        type: extra?.containerId ? "text" : "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 60,
        angle: 0 as Radians,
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

    const makeArrowBinding = (elementId: string) => ({
      elementId,
      focus: 0,
      gap: 4,
      fixedPoint: [0.5, 0.5] as [number, number],
      mode: "orbit" as const,
    });

    it("repairs buried and separated live bound texts without cascading unrelated indices or mutating inputs", () => {
      // Case 1: buried text (Peer A moved container R to front at "a3", Peer B edited T at old "a1")
      const rectLocal = makeElement("R", 3, 10, "a3", {
        boundElements: [{ id: "T", type: "text" }],
      });
      const textLocal = makeElement("T", 2, 11, "a4", { containerId: "R" });
      const sibling = makeElement("S", 1, 12, "a2");

      const rectRemote = makeElement("R", 1, 20, "a0", {
        boundElements: [{ id: "T", type: "text" }],
      }) as RemoteExcalidrawElement;
      const textRemote = makeElement("T", 4, 21, "a1", {
        containerId: "R",
      }) as RemoteExcalidrawElement;

      const buriedReconciled = reconcileElements(
        [sibling, rectLocal, textLocal],
        [rectRemote, textRemote, sibling as RemoteExcalidrawElement],
        emptyState,
      );

      expect(buriedReconciled.map((e) => e.id)).toEqual(["S", "R", "T"]);
      expect(buriedReconciled.find((e) => e.id === "S")?.index).toBe("a2");
      expect(buriedReconciled.find((e) => e.id === "R")?.index).toBe("a3");
      expect(buriedReconciled.find((e) => e.id === "R")).toBe(rectLocal);
      expect(buriedReconciled.find((e) => e.id === "S")).toBe(sibling);
      // Caller input textRemote was NOT mutated in place
      expect(textRemote.index).toBe("a1");
      expect(() =>
        validateFractionalIndices(buriedReconciled, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();

      // Case 2: separated text AFTER container ([R("a0"), S("a2"), T("a4")]) plus unrelated duplicate indices [A("a5"), B("a5")]
      // Must NOT cascade S("a2") even while resolving duplicate A/B in the same pass
      const rSep = makeElement("R", 2, 10, "a0", {
        boundElements: [{ id: "T", type: "text" }],
      });
      const sSep = makeElement("S", 1, 11, "a2");
      const tSep = makeElement("T", 3, 12, "a4", { containerId: "R" });
      const dupA = makeElement("A", 1, 13, "a5");
      const dupB = makeElement("B", 1, 14, "a5");

      const sepReconciled = reconcileElements(
        [rSep, sSep, dupA],
        [tSep, dupB] as RemoteExcalidrawElement[],
        emptyState,
      );

      expect(sepReconciled.map((e) => e.id)).toEqual(["R", "T", "S", "A", "B"]);
      expect(sepReconciled.find((e) => e.id === "R")?.index).toBe("a0");
      expect(sepReconciled.find((e) => e.id === "S")?.index).toBe("a2");
      expect(sepReconciled.find((e) => e.id === "S")).toBe(sSep);
      expect(tSep.index).toBe("a4");
      expect(() =>
        validateFractionalIndices(sepReconciled, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();

      // Case 3: arrow bound label before arrow gets relocated after arrow with angle reset to 0
      const arrowLabel = makeElement("AT", 2, 10, "a0", {
        containerId: "AR",
        angle: 0.7 as Radians,
      });
      const arrow = makeElement("AR", 2, 11, "a2", {
        type: "arrow",
        angle: 0.7 as Radians,
        boundElements: [{ id: "AT", type: "text" }],
      });
      const arrowReconciled = reconcileElements(
        [arrow],
        [arrowLabel as RemoteExcalidrawElement],
        emptyState,
      );
      expect(arrowReconciled.map((e) => e.id)).toEqual(["AR", "AT"]);
      expect(arrowReconciled[1].angle).toBe(0);
      expect(arrowLabel.angle).toBe(0.7);
      expect(() =>
        validateFractionalIndices(arrowReconciled, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();

      // Case 4: deleted tombstone container listing live text must NOT hijack live text from its new live container
      const deletedContainer = makeElement("C_DEL", 2, 10, "a0", {
        isDeleted: true,
        boundElements: [{ id: "T_LIVE", type: "text" }],
      });
      const liveContainer = makeElement("C_NEW", 2, 11, "a3", {
        boundElements: [{ id: "T_LIVE", type: "text" }],
      });
      const liveText = makeElement("T_LIVE", 3, 12, "a1", {
        containerId: "C_NEW",
      });

      const tombstoneOrderReconciled = reconcileElements(
        [deletedContainer, liveText],
        [liveContainer as RemoteExcalidrawElement],
        emptyState,
      );
      expect(tombstoneOrderReconciled.map((e) => e.id)).toEqual([
        "C_DEL",
        "C_NEW",
        "T_LIVE",
      ]);
      // Deleted tombstone container keeps its original reference & boundElements untouched for undo
      expect(tombstoneOrderReconciled[0]).toBe(deletedContainer);
      expect(tombstoneOrderReconciled[0].boundElements).toEqual([
        { id: "T_LIVE", type: "text" },
      ]);
      expect(() =>
        validateFractionalIndices(tombstoneOrderReconciled, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();
    });

    it("detaches orphaned live bound text on deleted containers while preserving tombstones for undo", () => {
      // Peer A deletes sticky note + label (v2); Peer B edits label (v3)
      const deletedNote = makeElement("N1", 2, 10, "a0", {
        type: "stickynote",
        isDeleted: true,
        boundElements: [{ id: "L1", type: "text" }],
      });
      const deletedLabel = makeElement("L1", 2, 11, "a1", {
        containerId: "N1",
        baseFontSize: 20,
        isDeleted: true,
      });
      const liveEditedLabel = makeElement("L1", 3, 21, "a1", {
        containerId: "N1",
        baseFontSize: 20,
        isDeleted: false,
      });

      const peerA = reconcileElements(
        [deletedNote, deletedLabel],
        [liveEditedLabel as RemoteExcalidrawElement],
        emptyState,
      );
      const peerB = reconcileElements(
        [liveEditedLabel],
        [deletedNote, deletedLabel] as RemoteExcalidrawElement[],
        emptyState,
      );

      for (const reconciled of [peerA, peerB]) {
        const note = reconciled.find((e) => e.id === "N1")!;
        const label = reconciled.find(
          (e) => e.id === "L1",
        ) as ExcalidrawTextElement;
        expect(note.isDeleted).toBe(true);
        // Tombstone container stays intact for undo
        expect(note.boundElements).toEqual([{ id: "L1", type: "text" }]);
        // Live orphaned text is unbound & sticky baseFontSize cleared
        expect(label.isDeleted).toBe(false);
        expect(label.containerId).toBeNull();
        expect(label.baseFontSize).toBeNull();
        expect(label.version).toBe(3);
        expect(label.versionNonce).toBe(21);
      }
      expect(peerA).toEqual(peerB);
      // Input not mutated
      expect(
        (liveEditedLabel as unknown as ExcalidrawTextElement).containerId,
      ).toBe("N1");

      // Both deleted tombstones remain completely untouched (zero clones)
      const bothDeleted = reconcileElements(
        [deletedNote, deletedLabel],
        [],
        emptyState,
      );
      expect(bothDeleted[0]).toBe(deletedNote);
      expect(bothDeleted[1]).toBe(deletedLabel);
      expect(
        (bothDeleted[1] as unknown as ExcalidrawTextElement).containerId,
      ).toBe("N1");
    });

    it("repairs half-bound text and deterministically resolves concurrent 2-text conflicts symmetrically", () => {
      // 1. Unbound text (containerId: null) + restyled container carrying stale boundElements: [T] -> drop T from container
      const staleContainer = makeElement("C1", 3, 10, "a0", {
        boundElements: [{ id: "T1", type: "text" }],
      });
      const unboundText = makeElement("T1", 2, 11, "a1", {
        type: "text",
        containerId: null,
      });
      const unboundArrow = makeElement("A1", 2, 12, "a2", {
        type: "arrow",
        endBinding: makeArrowBinding("T1"),
      });

      const dropStaleA = reconcileElements(
        [staleContainer],
        [unboundText, unboundArrow] as RemoteExcalidrawElement[],
        emptyState,
      );
      const dropStaleB = reconcileElements(
        [unboundText, unboundArrow],
        [staleContainer as RemoteExcalidrawElement],
        emptyState,
      );
      expect(dropStaleA).toEqual(dropStaleB);
      expect(dropStaleA.find((e) => e.id === "C1")?.boundElements).toEqual([]);
      expect(
        (
          dropStaleA.find(
            (e) => e.id === "T1",
          ) as unknown as ExcalidrawTextElement
        ).containerId,
      ).toBeNull();
      // Arrow bound to the unbound text remains valid and synced
      expect(dropStaleA.find((e) => e.id === "T1")?.boundElements).toEqual([
        { id: "A1", type: "arrow" },
      ]);
      expect(
        (
          dropStaleA.find(
            (e) => e.id === "A1",
          ) as unknown as ExcalidrawArrowElement
        ).endBinding?.elementId,
      ).toBe("T1");

      // 2. Live text claiming containerId + restyled container missing T -> adds T to container.boundElements
      const restyledContainer = makeElement("C2", 3, 10, "a0", {
        angle: 0.5 as Radians,
        boundElements: [],
      });
      const claimingText = makeElement("T2", 2, 11, "a1", {
        containerId: "C2",
        angle: 0 as Radians,
      });
      const addMissingA = reconcileElements(
        [restyledContainer],
        [claimingText as RemoteExcalidrawElement],
        emptyState,
      );
      const addMissingB = reconcileElements(
        [claimingText],
        [restyledContainer as RemoteExcalidrawElement],
        emptyState,
      );
      expect(addMissingA).toEqual(addMissingB);
      expect(addMissingA.find((e) => e.id === "C2")?.boundElements).toEqual([
        { id: "T2", type: "text" },
      ]);
      expect(addMissingA.find((e) => e.id === "T2")?.angle).toBe(0.5);

      // 3. Concurrent 2-text bind to same container: pure associative priority
      //    (valid > version > lower versionNonce > id) independent of container.boundElements
      const cPeerA = makeElement("C3", 2, 10, "a0", {
        boundElements: [{ id: "T_A", type: "text" }],
      });
      const tPeerA = makeElement("T_A", 1, 11, "a1", { containerId: "C3" });
      const cPeerB = makeElement("C3", 2, 20, "a0", {
        boundElements: [{ id: "T_B", type: "text" }],
      });
      const tPeerB = makeElement("T_B", 1, 21, "a2", { containerId: "C3" });

      // Same version (1), T_A has lower nonce (11 < 21) -> T_A wins identically on both peers
      const twoTextA = reconcileElements(
        [cPeerA, tPeerA],
        [cPeerB, tPeerB] as RemoteExcalidrawElement[],
        emptyState,
      );
      const twoTextB = reconcileElements(
        [cPeerB, tPeerB],
        [cPeerA, tPeerA] as RemoteExcalidrawElement[],
        emptyState,
      );
      expect(twoTextA).toEqual(twoTextB);
      expect(twoTextA.find((e) => e.id === "C3")?.boundElements).toEqual([
        { id: "T_A", type: "text" },
      ]);
      expect(
        (
          twoTextA.find(
            (e) => e.id === "T_A",
          ) as unknown as ExcalidrawTextElement
        ).containerId,
      ).toBe("C3");
      expect(
        (
          twoTextA.find(
            (e) => e.id === "T_B",
          ) as unknown as ExcalidrawTextElement
        ).containerId,
      ).toBeNull();

      // 4. 3-peer associativity for 2-text conflict (reconcile(reconcile(A, C), B) === reconcile(reconcile(B, C), A))
      //    Even though Peer A's container initially lists T_A and Peer C restyles C to v3,
      //    T_B (v5) MUST win identically regardless of 3-peer arrival order (no permanent split-brain).
      const c3PeerA = makeElement("C4", 2, 10, "a0", {
        boundElements: [{ id: "T_A4", type: "text" }],
      });
      const t3PeerA = makeElement("T_A4", 1, 11, "a1", { containerId: "C4" });
      const c3PeerB = makeElement("C4", 2, 20, "a0", {
        boundElements: [{ id: "T_B4", type: "text" }],
      });
      const t3PeerB = makeElement("T_B4", 5, 21, "a2", { containerId: "C4" });
      const c3PeerC = makeElement("C4", 3, 30, "a0", { boundElements: [] });

      const peerAState = [c3PeerA, t3PeerA];
      const peerBState = [c3PeerB, t3PeerB];
      const peerCState = [c3PeerC];

      const acThenB = reconcileElements(
        reconcileElements(
          cloneJSON(peerAState),
          cloneJSON(peerCState) as RemoteExcalidrawElement[],
          emptyState,
        ),
        cloneJSON(peerBState) as RemoteExcalidrawElement[],
        emptyState,
      );
      const bcThenA = reconcileElements(
        reconcileElements(
          cloneJSON(peerBState),
          cloneJSON(peerCState) as RemoteExcalidrawElement[],
          emptyState,
        ),
        cloneJSON(peerAState) as RemoteExcalidrawElement[],
        emptyState,
      );

      expect(acThenB.map((e) => e.id)).toEqual(["C4", "T_B4", "T_A4"]);
      expect(bcThenA.map((e) => e.id)).toEqual(["C4", "T_B4", "T_A4"]);
      expect(acThenB.find((e) => e.id === "C4")?.boundElements).toEqual([
        { id: "T_B4", type: "text" },
      ]);
      expect(bcThenA.find((e) => e.id === "C4")?.boundElements).toEqual([
        { id: "T_B4", type: "text" },
      ]);
      expect(
        (
          acThenB.find(
            (e) => e.id === "T_B4",
          ) as unknown as ExcalidrawTextElement
        ).containerId,
      ).toBe("C4");
      expect(
        (
          bcThenA.find(
            (e) => e.id === "T_B4",
          ) as unknown as ExcalidrawTextElement
        ).containerId,
      ).toBe("C4");
      expect(
        (
          acThenB.find(
            (e) => e.id === "T_A4",
          ) as unknown as ExcalidrawTextElement
        ).containerId,
      ).toBeNull();
      expect(
        (
          bcThenA.find(
            (e) => e.id === "T_A4",
          ) as unknown as ExcalidrawTextElement
        ).containerId,
      ).toBeNull();
      expect(() =>
        validateFractionalIndices(acThenB, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();
      expect(() =>
        validateFractionalIndices(bcThenA, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();
    });

    it("preserves both arrows on concurrent 2-arrow bind and cleans stale, deleted, self-loop, and bound-text arrow bindings", () => {
      // 1. Concurrent 2-arrow bind to same container without bumping version
      const rectPeerA = makeElement("R1", 2, 10, "a0", {
        boundElements: [{ id: "A1", type: "arrow" }],
      });
      const arrow1 = makeElement("A1", 1, 11, "a1", {
        type: "arrow",
        endBinding: makeArrowBinding("R1"),
      });

      const rectPeerB = makeElement("R1", 2, 20, "a0", {
        boundElements: [{ id: "A2", type: "arrow" }],
      });
      const arrow2 = makeElement("A2", 1, 21, "a2", {
        type: "arrow",
        startBinding: makeArrowBinding("R1"),
      });

      const mergedA = reconcileElements(
        [rectPeerA, arrow1],
        [rectPeerB, arrow2] as RemoteExcalidrawElement[],
        emptyState,
      );
      const mergedB = reconcileElements(
        [rectPeerB, arrow2],
        [rectPeerA, arrow1] as RemoteExcalidrawElement[],
        emptyState,
      );
      expect(mergedA).toEqual(mergedB);
      const mergedRect = mergedA.find((e) => e.id === "R1")!;
      expect(mergedRect.boundElements).toEqual([
        { id: "A1", type: "arrow" },
        { id: "A2", type: "arrow" },
      ]);
      expect(mergedRect.version).toBe(2);
      expect(mergedRect.versionNonce).toBe(10);
      // Idempotence: re-reconciling yields zero further clones
      const reMerged = reconcileElements(
        mergedA,
        [rectPeerB, arrow2] as RemoteExcalidrawElement[],
        emptyState,
      );
      expect(reMerged[0]).toBe(mergedA[0]);
      expect(reMerged[1]).toBe(mergedA[1]);
      expect(reMerged[2]).toBe(mergedA[2]);

      // 1b. 3-peer associativity for 3-arrow concurrent bind (identical canonical boundElements order)
      const r3A = makeElement("R3", 2, 100, "a0", {
        boundElements: [{ id: "A1", type: "arrow" }],
      });
      const r3B = makeElement("R3", 2, 200, "a0", {
        boundElements: [{ id: "A2", type: "arrow" }],
      });
      const r3C = makeElement("R3", 2, 300, "a0", {
        boundElements: [{ id: "A3", type: "arrow" }],
      });
      const a3_1 = makeElement("A1", 1, 11, "a1", {
        type: "arrow",
        endBinding: makeArrowBinding("R3"),
      });
      const a3_2 = makeElement("A2", 1, 21, "a2", {
        type: "arrow",
        endBinding: makeArrowBinding("R3"),
      });
      const a3_3 = makeElement("A3", 1, 31, "a3", {
        type: "arrow",
        endBinding: makeArrowBinding("R3"),
      });

      const abThenC = reconcileElements(
        reconcileElements(
          [r3A, a3_1],
          [r3B, a3_2] as RemoteExcalidrawElement[],
          emptyState,
        ),
        [r3C, a3_3] as RemoteExcalidrawElement[],
        emptyState,
      );
      const acThenBArrows = reconcileElements(
        reconcileElements(
          [r3A, a3_1],
          [r3C, a3_3] as RemoteExcalidrawElement[],
          emptyState,
        ),
        [r3B, a3_2] as RemoteExcalidrawElement[],
        emptyState,
      );
      const bcThenAArrows = reconcileElements(
        reconcileElements(
          [r3B, a3_2],
          [r3C, a3_3] as RemoteExcalidrawElement[],
          emptyState,
        ),
        [r3A, a3_1] as RemoteExcalidrawElement[],
        emptyState,
      );
      expect(abThenC).toEqual(acThenBArrows);
      expect(abThenC).toEqual(bcThenAArrows);
      expect(abThenC.find((e) => e.id === "R3")?.boundElements).toEqual([
        { id: "A1", type: "arrow" },
        { id: "A2", type: "arrow" },
        { id: "A3", type: "arrow" },
      ]);

      // 2. Self-loop arrow (startBinding + endBinding both on R2) appears once in R2.boundElements
      const rLoop = makeElement("R2", 1, 10, "a0", { boundElements: [] });
      const loopArrow = makeElement("A_LOOP", 1, 11, "a1", {
        type: "arrow",
        startBinding: makeArrowBinding("R2"),
        endBinding: makeArrowBinding("R2"),
      });
      const loopReconciled = reconcileElements(
        [rLoop],
        [loopArrow as RemoteExcalidrawElement],
        emptyState,
      );
      expect(loopReconciled.find((e) => e.id === "R2")?.boundElements).toEqual([
        { id: "A_LOOP", type: "arrow" },
      ]);

      // 3. Deleted target clears live arrow bindings while keeping deleted target tombstone intact;
      //    detached arrow drops stale entry from container; arrow targeting bound text is cleared
      const deletedTarget = makeElement("R_DEL", 2, 10, "a0", {
        isDeleted: true,
        boundElements: [{ id: "A_LIVE", type: "arrow" }],
      });
      const liveContainer = makeElement("R_LIVE", 3, 11, "a1", {
        boundElements: [
          { id: "T_BOUND", type: "text" },
          { id: "A_DETACHED", type: "arrow" },
        ],
      });
      const boundText = makeElement("T_BOUND", 1, 12, "a2", {
        containerId: "R_LIVE",
      });
      const arrowToDeletedAndBoundText = makeElement("A_LIVE", 3, 13, "a3", {
        type: "arrow",
        startBinding: makeArrowBinding("R_DEL"),
        endBinding: makeArrowBinding("T_BOUND"),
      });
      const detachedArrow = makeElement("A_DETACHED", 3, 14, "a4", {
        type: "arrow",
        startBinding: null,
        endBinding: null,
      });

      const cleaned = reconcileElements(
        [deletedTarget, liveContainer, boundText],
        [
          arrowToDeletedAndBoundText,
          detachedArrow,
        ] as RemoteExcalidrawElement[],
        emptyState,
      );

      expect(cleaned.find((e) => e.id === "R_DEL")).toBe(deletedTarget);
      expect(cleaned.find((e) => e.id === "R_DEL")?.boundElements).toEqual([
        { id: "A_LIVE", type: "arrow" },
      ]);
      expect(cleaned.find((e) => e.id === "R_LIVE")?.boundElements).toEqual([
        { id: "T_BOUND", type: "text" },
      ]);
      const cleanedArrow = cleaned.find(
        (e) => e.id === "A_LIVE",
      ) as unknown as ExcalidrawArrowElement;
      expect(cleanedArrow.startBinding).toBeNull();
      expect(cleanedArrow.endBinding).toBeNull();
      // Input not mutated
      expect(
        (arrowToDeletedAndBoundText as unknown as ExcalidrawArrowElement)
          .startBinding?.elementId,
      ).toBe("R_DEL");
    });

    it("clears orphaned live frameId, preserves deleted child tombstones, and syncs bound-text frameId with container", () => {
      const deletedFrame = makeElement("F_DEL", 2, 10, "a0", {
        type: "frame",
        isDeleted: true,
      });
      const liveOrphanChild = makeElement("E_LIVE", 3, 11, "a1", {
        frameId: "F_DEL",
      });
      const deletedChild = makeElement("E_DEL", 2, 12, "a2", {
        isDeleted: true,
        frameId: "F_DEL",
      });

      const liveFrame = makeElement("F_LIVE", 1, 13, "a3", {
        type: "frame",
      });
      const movedContainer = makeElement("C_IN_FRAME", 3, 14, "a4", {
        frameId: "F_LIVE",
        boundElements: [{ id: "T_LAG", type: "text" }],
      });
      const laggingBoundText = makeElement("T_LAG", 3, 15, "a5", {
        containerId: "C_IN_FRAME",
        frameId: null,
      });

      const peerA = reconcileElements(
        [deletedFrame, deletedChild, liveFrame, movedContainer],
        [liveOrphanChild, laggingBoundText] as RemoteExcalidrawElement[],
        emptyState,
      );
      const peerB = reconcileElements(
        [liveOrphanChild, laggingBoundText],
        [
          deletedFrame,
          deletedChild,
          liveFrame,
          movedContainer,
        ] as RemoteExcalidrawElement[],
        emptyState,
      );

      expect(peerA).toEqual(peerB);
      expect(peerA.find((e) => e.id === "E_LIVE")?.frameId).toBeNull();
      // Deleted child tombstone keeps its frameId untouched
      expect(peerA.find((e) => e.id === "E_DEL")).toBe(deletedChild);
      expect(peerA.find((e) => e.id === "E_DEL")?.frameId).toBe("F_DEL");
      // Bound text frameId synced to live container's frameId
      expect(peerA.find((e) => e.id === "T_LAG")?.frameId).toBe("F_LIVE");
      // Inputs not mutated
      expect(liveOrphanChild.frameId).toBe("F_DEL");
      expect(laggingBoundText.frameId).toBeNull();
    });

    it("preserves exact object references for active newElement and multiElement during relational repair", () => {
      // 1. newElement arrow whose bound target & frame are deleted remotely stays === appState.newElement
      const localTarget = makeElement("B_DEL", 1, 10, "a0");
      const remoteDeletedTarget = makeElement("B_DEL", 2, 20, "a0", {
        isDeleted: true,
      }) as RemoteExcalidrawElement;
      const localFrame = makeElement("F_DEL", 1, 11, "a1", { type: "frame" });
      const remoteDeletedFrame = makeElement("F_DEL", 2, 21, "a1", {
        type: "frame",
        isDeleted: true,
      }) as RemoteExcalidrawElement;
      const newArrow = makeElement("AR_NEW", 1, 12, "a2", {
        type: "arrow",
        frameId: "F_DEL",
        startBinding: makeArrowBinding("B_DEL"),
      });

      const reconciledNew = reconcileElements(
        [localTarget, localFrame, newArrow],
        [remoteDeletedTarget, remoteDeletedFrame],
        { newElement: newArrow } as unknown as AppState,
      );
      expect(reconciledNew.find((e) => e.id === "AR_NEW")).toBe(newArrow);

      // Once gesture finishes (newElement: null), reconciliation repairs the arrow cleanly
      const repairedAfterNew = reconcileElements(reconciledNew, [], emptyState);
      const repairedArrow = repairedAfterNew.find(
        (e) => e.id === "AR_NEW",
      ) as unknown as ExcalidrawArrowElement;
      expect(repairedArrow).not.toBe(newArrow);
      expect(repairedArrow.startBinding).toBeNull();
      expect(repairedArrow.frameId).toBeNull();

      // 2. multiElement line in remotely deleted frame stays === appState.multiElement
      const multiLine = makeElement("ML_1", 1, 13, "a3", {
        type: "line",
        frameId: "F_DEL",
      });
      const reconciledMulti = reconcileElements(
        [localFrame, multiLine],
        [remoteDeletedFrame],
        { multiElement: multiLine } as unknown as AppState,
      );
      expect(reconciledMulti.find((e) => e.id === "ML_1")).toBe(multiLine);
    });

    it("protects localAppState.editingFrame from concurrent remote overwrites until rename finishes", () => {
      const localFrame = makeElement("F_EDIT", 6, 10, "a0", {
        type: "frame",
        name: "Draft Title",
      });
      const localOther = makeElement("R_OTHER", 1, 11, "a1");
      const remoteFrameRename = makeElement("F_EDIT", 12, 20, "a0", {
        type: "frame",
        name: "Remote Old Name",
      }) as RemoteExcalidrawElement;
      const remoteFrameDelete = makeElement("F_EDIT", 15, 21, "a0", {
        type: "frame",
        isDeleted: true,
      }) as RemoteExcalidrawElement;
      const remoteOther = makeElement("R_OTHER", 4, 22, "a1", {
        x: 320,
      }) as RemoteExcalidrawElement;

      // While editingFrame === F_EDIT, higher-version remote rename is discarded while unrelated elements merge
      const duringRename = reconcileElements(
        [localFrame, localOther],
        [remoteFrameRename, remoteOther],
        { editingFrame: "F_EDIT" } as unknown as AppState,
      );
      expect(
        (
          duringRename.find((e) => e.id === "F_EDIT") as unknown as {
            name: string;
          }
        ).name,
      ).toBe("Draft Title");
      expect(duringRename.find((e) => e.id === "R_OTHER")?.x).toBe(320);

      // Remote deletion of the frame being actively renamed is also discarded while editingFrame is active
      const duringDelete = reconcileElements(
        [localFrame],
        [remoteFrameDelete],
        { editingFrame: "F_EDIT" } as unknown as AppState,
      );
      expect(duringDelete.find((e) => e.id === "F_EDIT")?.isDeleted).toBe(
        false,
      );

      // Once editingFrame clears to null, higher-version remote updates apply normally
      const afterEdit = reconcileElements([localFrame], [remoteFrameRename], {
        editingFrame: null,
      } as unknown as AppState);
      expect(
        (
          afterEdit.find((e) => e.id === "F_EDIT") as unknown as {
            name: string;
          }
        ).name,
      ).toBe("Remote Old Name");
    });

    it("syncs concurrent remote bound arrows and bound texts onto an active resizingElement immediately while preserving local resize geometry", () => {
      const resizingRect = makeElement("R_RESIZE", 2, 14, "a0", {
        width: 240,
        height: 160,
        boundElements: null,
      });
      const remoteHigherRect = makeElement("R_RESIZE", 5, 24, "a0", {
        width: 100,
        height: 80,
        boundElements: [
          { id: "AR_REMOTE", type: "arrow" },
          { id: "T_REMOTE", type: "text" },
        ],
      }) as RemoteExcalidrawElement;
      const remoteArrow = makeElement("AR_REMOTE", 1, 25, "a2", {
        type: "arrow",
        endBinding: makeArrowBinding("R_RESIZE"),
      }) as RemoteExcalidrawElement;
      const remoteText = makeElement("T_REMOTE", 1, 26, "a3", {
        type: "text",
        containerId: "R_RESIZE",
      }) as RemoteExcalidrawElement;

      const reconciledResize = reconcileElements(
        [resizingRect],
        [remoteHigherRect, remoteArrow, remoteText],
        { resizingElement: resizingRect } as unknown as AppState,
      );

      const mergedRect = reconciledResize.find((e) => e.id === "R_RESIZE")!;
      // Local in-progress resize geometry is preserved (remote width/height discarded)
      expect(mergedRect.width).toBe(240);
      expect(mergedRect.height).toBe(160);
      expect(mergedRect.version).toBe(2);
      // Concurrent remote bound arrow and bound text are synced immediately so subsequent resize moves keep arrows attached
      expect(mergedRect.boundElements).toEqual([
        { id: "AR_REMOTE", type: "arrow" },
        { id: "T_REMOTE", type: "text" },
      ]);
      // Bound text immediately follows the container in z-order
      const rectIdx = reconciledResize.findIndex((e) => e.id === "R_RESIZE");
      const textIdx = reconciledResize.findIndex((e) => e.id === "T_REMOTE");
      expect(textIdx).toBe(rectIdx + 1);
      // Original input element was not mutated in place
      expect(resizingRect.boundElements).toBeNull();
    });

    it("preserves the 1:1 container-to-bound-text invariant when an active newElement bound text competes with a higher-version remote text", () => {
      const container = makeElement("C_RACE", 2, 10, "a0", {
        boundElements: [{ id: "T_LOCAL", type: "text" }],
      });
      const spacer = makeElement("R_MID", 1, 11, "a1");
      const localNewText = makeElement("T_LOCAL", 1, 12, "a2", {
        type: "text",
        containerId: "C_RACE",
      });
      const remoteWinningText = makeElement("T_REMOTE", 5, 20, "a0V", {
        type: "text",
        containerId: "C_RACE",
      }) as RemoteExcalidrawElement;

      const duringDraft = reconcileElements(
        [container, spacer, localNewText],
        [remoteWinningText],
        { newElement: localNewText } as unknown as AppState,
      );

      // Active newElement keeps its exact object reference and binding
      expect(duringDraft.find((e) => e.id === "T_LOCAL")).toBe(localNewText);
      expect(
        (
          duringDraft.find(
            (e) => e.id === "T_LOCAL",
          ) as unknown as ExcalidrawTextElement
        ).containerId,
      ).toBe("C_RACE");

      // Competing remote text MUST be detached so strictly one live text claims C_RACE
      const competingTexts = duringDraft.filter(
        (e) =>
          !e.isDeleted &&
          e.type === "text" &&
          (e as unknown as ExcalidrawTextElement).containerId === "C_RACE",
      );
      expect(competingTexts.map((e) => e.id)).toEqual(["T_LOCAL"]);
      expect(
        (
          duringDraft.find(
            (e) => e.id === "T_REMOTE",
          ) as unknown as ExcalidrawTextElement
        ).containerId,
      ).toBeNull();
      expect(duringDraft.find((e) => e.id === "C_RACE")?.boundElements).toEqual(
        [{ id: "T_LOCAL", type: "text" }],
      );
      const cIdx = duringDraft.findIndex((e) => e.id === "C_RACE");
      const tIdx = duringDraft.findIndex((e) => e.id === "T_LOCAL");
      expect(tIdx).toBe(cIdx + 1);
      // Input not mutated
      expect(
        (remoteWinningText as unknown as ExcalidrawTextElement).containerId,
      ).toBe("C_RACE");
    });

    it("clears stale baseFontSize when a sticky note is concurrently converted to a non-sticky shape or text is unbound", () => {
      // Peer A converts sticky note N1 -> rectangle (v3); Peer B edits its bound label L1 (v3, baseFontSize: 20)
      const convertedRect = makeElement("N1", 3, 10, "a0", {
        type: "rectangle",
        boundElements: [{ id: "L1", type: "text" }],
      });
      const stickyNoteOld = makeElement("N1", 2, 9, "a0", {
        type: "stickynote",
        boundElements: [{ id: "L1", type: "text" }],
      });
      const labelOld = makeElement("L1", 2, 11, "a1", {
        containerId: "N1",
        baseFontSize: null,
      });
      const labelWithStickyFont = makeElement("L1", 3, 21, "a1", {
        containerId: "N1",
        baseFontSize: 20,
      });

      const peerA = reconcileElements(
        [convertedRect, labelOld],
        [stickyNoteOld, labelWithStickyFont] as RemoteExcalidrawElement[],
        emptyState,
      );
      const peerB = reconcileElements(
        [stickyNoteOld, labelWithStickyFont],
        [convertedRect, labelOld] as RemoteExcalidrawElement[],
        emptyState,
      );
      expect(peerA).toEqual(peerB);
      const repairedLabel = peerA.find(
        (e) => e.id === "L1",
      ) as unknown as ExcalidrawTextElement;
      expect(repairedLabel.containerId).toBe("N1");
      expect(repairedLabel.baseFontSize).toBeNull();
      // Input not mutated
      expect(
        (labelWithStickyFont as unknown as ExcalidrawTextElement).baseFontSize,
      ).toBe(20);

      // Live unbound text carrying stale baseFontSize also clears it, while valid sticky label keeps it untouched
      const validSticky = makeElement("S_OK", 1, 30, "a2", {
        type: "stickynote",
        boundElements: [{ id: "SL_OK", type: "text" }],
      });
      const validStickyLabel = makeElement("SL_OK", 1, 31, "a3", {
        containerId: "S_OK",
        baseFontSize: 20,
      });
      const staleUnboundText = makeElement("T_STALE", 1, 32, "a4", {
        type: "text",
        containerId: null,
        baseFontSize: 20,
      });

      const checked = reconcileElements(
        [validSticky, validStickyLabel, staleUnboundText],
        [],
        emptyState,
      );
      expect(checked.find((e) => e.id === "SL_OK")).toBe(validStickyLabel);
      expect(
        (
          checked.find(
            (e) => e.id === "SL_OK",
          ) as unknown as ExcalidrawTextElement
        ).baseFontSize,
      ).toBe(20);
      expect(
        (
          checked.find(
            (e) => e.id === "T_STALE",
          ) as unknown as ExcalidrawTextElement
        ).baseFontSize,
      ).toBeNull();
    });
  });

  describe("immutable deterministic post-merge re-indexing", () => {
    const makeElement = (
      id: string,
      version: number,
      versionNonce: number,
      index: string,
      extra?: Record<string, unknown>,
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
        updated: 100,
        link: null,
        locked: false,
        ...extra,
      } as unknown as OrderedExcalidrawElement);

    const deepFreeze = <T>(value: T): T => {
      if (value && typeof value === "object") {
        Object.freeze(value);
        for (const prop of Object.values(value as Record<string, unknown>)) {
          deepFreeze(prop);
        }
      }
      return value;
    };

    const emptyState = {} as AppState;

    it("does not throw on deeply frozen colliding inputs and preserves untouched references", () => {
      const localA = deepFreeze(
        makeElement("A", 1, 10, "a0", { updated: 111 }),
      );
      const remoteB = deepFreeze(
        makeElement("B", 1, 20, "a0", { updated: 222 }),
      ) as RemoteExcalidrawElement;
      const localArr = deepFreeze([localA]);
      const remoteArr = deepFreeze([remoteB]);

      const merged = reconcileElements(localArr, remoteArr, emptyState);

      expect(merged.map((e) => e.id)).toEqual(["A", "B"]);
      // Untouched winner keeps exact object identity
      expect(merged[0]).toBe(localA);
      // Colliding element is shallow-cloned with deduplicated index and zero metadata drift
      expect(merged[1]).not.toBe(remoteB);
      expect(merged[1].index > merged[0].index).toBe(true);
      expect(merged[1].version).toBe(1);
      expect(merged[1].versionNonce).toBe(20);
      expect(merged[1].updated).toBe(222);
      // Frozen inputs remain untouched
      expect(localA.index).toBe("a0");
      expect(remoteB.index).toBe("a0");

      // Frozen active newElement colliding on index also does not throw
      const frozenNew = deepFreeze(
        makeElement("Z_NEW", 1, 30, "a0", { updated: 333 }),
      );
      const mergedFrozenNew = reconcileElements(
        deepFreeze([frozenNew]),
        deepFreeze([localA as unknown as RemoteExcalidrawElement]),
        { newElement: frozenNew } as unknown as AppState,
      );
      expect(mergedFrozenNew.map((e) => e.id)).toEqual(["A", "Z_NEW"]);
      expect(mergedFrozenNew[1]).not.toBe(frozenNew);
      expect(mergedFrozenNew[1].index > mergedFrozenNew[0].index).toBe(true);
      expect(mergedFrozenNew[1].version).toBe(1);
      expect(mergedFrozenNew[1].versionNonce).toBe(30);
      expect(mergedFrozenNew[1].updated).toBe(333);

      // Writable active newElement colliding on index keeps exact === reference without bumping version/versionNonce/updated
      const writableNew = makeElement("Z_LIVE", 1, 40, "a0", { updated: 444 });
      const mergedWritableNew = reconcileElements(
        [writableNew],
        [localA as unknown as RemoteExcalidrawElement],
        { newElement: writableNew } as unknown as AppState,
      );
      expect(mergedWritableNew.map((e) => e.id)).toEqual(["A", "Z_LIVE"]);
      expect(mergedWritableNew[1]).toBe(writableNew);
      expect(writableNew.index > localA.index).toBe(true);
      expect(writableNew.version).toBe(1);
      expect(writableNew.versionNonce).toBe(40);
      expect(writableNew.updated).toBe(444);
    });

    it("converges byte-identically across peers without forging version++ or random versionNonce on collisions or bound-text relocation", () => {
      const peer1A = deepFreeze(
        makeElement("A", 1, 10, "a0", { updated: 100 }),
      );
      const peer2B = deepFreeze(
        makeElement("B", 1, 20, "a0", { updated: 200 }),
      );

      const merge12 = reconcileElements(
        [peer1A],
        [peer2B as RemoteExcalidrawElement],
        emptyState,
      );
      const merge21 = reconcileElements(
        [peer2B],
        [peer1A as RemoteExcalidrawElement],
        emptyState,
      );

      // Full byte-for-byte convergence (index, version, versionNonce, updated)
      expect(merge12).toEqual(merge21);
      expect(merge12[1]).toMatchObject({
        id: "B",
        version: 1,
        versionNonce: 20,
        updated: 200,
      });

      // Because re-indexing did not forge v2 on B, a real concurrent v2 edit from Peer 2 ALWAYS wins (even with max versionNonce)
      const realV2EditOnB = deepFreeze(
        makeElement("B", 2, 2_000_000_000, "a0", { x: 555, updated: 300 }),
      ) as RemoteExcalidrawElement;
      const afterRealEdit = reconcileElements(
        merge12,
        [realV2EditOnB],
        emptyState,
      );
      expect(afterRealEdit.find((e) => e.id === "B")).toMatchObject({
        x: 555,
        version: 2,
        versionNonce: 2_000_000_000,
      });
      expect(afterRealEdit[1].index > afterRealEdit[0].index).toBe(true);

      // Relocated bound text also converges byte-identically without version/nonce drift
      const container = deepFreeze(
        makeElement("R", 1, 50, "a0", {
          boundElements: [{ id: "T", type: "text" }],
          updated: 500,
        }),
      );
      const spacer = deepFreeze(
        makeElement("S", 1, 51, "a1", { updated: 501 }),
      );
      const detachedText = deepFreeze(
        makeElement("T", 1, 52, "a2", {
          type: "text",
          containerId: "R",
          updated: 502,
        }),
      );
      const relocA = reconcileElements(
        [container, spacer],
        [detachedText as RemoteExcalidrawElement],
        emptyState,
      );
      const relocB = reconcileElements(
        [detachedText],
        [container, spacer] as RemoteExcalidrawElement[],
        emptyState,
      );
      expect(relocA).toEqual(relocB);
      expect(relocA.map((e) => e.id)).toEqual(["R", "T", "S"]);
      expect(relocA[1]).toMatchObject({
        id: "T",
        version: 1,
        versionNonce: 52,
        updated: 502,
      });
      expect(() =>
        validateFractionalIndices(relocA, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();
    });

    it("deduplicates duplicate IDs inside localElements and remoteElements via LWW and converges with missing/malformed indices", () => {
      // 1. Duplicate IDs inside remoteElements: higher version always wins regardless of order
      const rOld = deepFreeze(makeElement("A", 1, 10, "a0", { x: 10 }));
      const rNew = deepFreeze(makeElement("A", 5, 20, "a0", { x: 500 }));
      const remoteForward = reconcileElements(
        [],
        [rOld, rNew] as RemoteExcalidrawElement[],
        emptyState,
      );
      const remoteBackward = reconcileElements(
        [],
        [rNew, rOld] as RemoteExcalidrawElement[],
        emptyState,
      );
      expect(remoteForward).toHaveLength(1);
      expect(remoteForward[0]).toBe(rNew);
      expect(remoteBackward).toEqual(remoteForward);

      // Same-version duplicate IDs inside remoteElements: lower versionNonce wins regardless of order
      const rTieHi = deepFreeze(makeElement("T", 2, 500, "a0", { x: 10 }));
      const rTieLo = deepFreeze(makeElement("T", 2, 100, "a0", { x: 99 }));
      expect(
        reconcileElements(
          [],
          [rTieHi, rTieLo] as RemoteExcalidrawElement[],
          emptyState,
        )[0],
      ).toBe(rTieLo);
      expect(
        reconcileElements(
          [],
          [rTieLo, rTieHi] as RemoteExcalidrawElement[],
          emptyState,
        )[0],
      ).toBe(rTieLo);

      // 2. Duplicate IDs inside localElements: trailing stale duplicate must NOT shadow newer local copy
      const localNew = deepFreeze(makeElement("L", 5, 20, "a0", { x: 555 }));
      const localStale = deepFreeze(makeElement("L", 1, 10, "a0", { x: 11 }));
      const remoteMid = deepFreeze(
        makeElement("L", 2, 30, "a0", { x: 222 }),
      ) as RemoteExcalidrawElement;
      const mergedLocalDup = reconcileElements(
        [localNew, localStale],
        [remoteMid],
        emptyState,
      );
      expect(mergedLocalDup).toHaveLength(1);
      expect(mergedLocalDup[0]).toBe(localNew);

      // Pinned active newElement wins over higher-version stale duplicate in localElements
      const staleHigher = deepFreeze(makeElement("N", 9, 5, "a0", { x: 1 }));
      const activeNew = makeElement("N", 1, 99, "a0", { x: 77 });
      const mergedPinned = reconcileElements([staleHigher, activeNew], [], {
        newElement: activeNew,
      } as unknown as AppState);
      expect(mergedPinned).toHaveLength(1);
      expect(mergedPinned[0]).toBe(activeNew);

      // 3. Peer convergence with missing (null) and malformed ("zd0032", "a!") indices
      const valid1 = deepFreeze(makeElement("V1", 1, 10, "a1"));
      const valid2 = deepFreeze(makeElement("V2", 1, 11, "a4"));
      const badZ = deepFreeze(makeElement("BAD_Z", 1, 12, "zd0032"));
      const missingIdx = deepFreeze(
        makeElement("NO_IDX", 1, 13, null as unknown as string),
      );
      const peer1 = reconcileElements(
        [valid1, badZ],
        [missingIdx, valid2] as RemoteExcalidrawElement[],
        emptyState,
      );
      const peer2 = reconcileElements(
        [missingIdx, valid2],
        [badZ, valid1] as RemoteExcalidrawElement[],
        emptyState,
      );
      expect(peer1).toEqual(peer2);
      expect(peer1.map((e) => e.id)).toEqual(["V1", "V2", "BAD_Z", "NO_IDX"]);
      // Valid elements keep exact original indices and references
      expect(peer1[0]).toBe(valid1);
      expect(peer1[1]).toBe(valid2);
      expect(() =>
        validateFractionalIndices(peer1, {
          shouldThrow: true,
          includeBoundTextValidation: true,
        }),
      ).not.toThrow();
    });

    it("breaks identical (version, versionNonce) and both-NaN ties commutatively and associatively without churning identical clones", () => {
      // 1. Identical (version, versionNonce), differing updated -> newer finite updated wins on both peers
      const olderEdit = deepFreeze(
        makeElement("E1", 2, 42, "a0", { x: 10, updated: 1000 }),
      );
      const newerEdit = deepFreeze(
        makeElement("E1", 2, 42, "a0", { x: 200, updated: 2000 }),
      );
      const u12 = reconcileElements(
        [olderEdit],
        [newerEdit as RemoteExcalidrawElement],
        emptyState,
      );
      const u21 = reconcileElements(
        [newerEdit],
        [olderEdit as RemoteExcalidrawElement],
        emptyState,
      );
      expect(u12).toEqual(u21);
      expect(u12[0]).toBe(newerEdit);

      // 2. Identical (version, versionNonce, updated), differing isDeleted -> tombstone wins on both peers
      const liveCopy = deepFreeze(
        makeElement("E2", 2, 42, "a0", {
          x: 10,
          updated: 1000,
          isDeleted: false,
        }),
      );
      const deletedCopy = deepFreeze(
        makeElement("E2", 2, 42, "a0", {
          x: 10,
          updated: 1000,
          isDeleted: true,
        }),
      );
      const d12 = reconcileElements(
        [liveCopy],
        [deletedCopy as RemoteExcalidrawElement],
        emptyState,
      );
      const d21 = reconcileElements(
        [deletedCopy],
        [liveCopy as RemoteExcalidrawElement],
        emptyState,
      );
      expect(d12).toEqual(d21);
      expect(d12[0]).toBe(deletedCopy);

      // 3. Identical (version, versionNonce, updated, isDeleted), differing payload -> 3-peer associative convergence
      const pA = deepFreeze(
        makeElement("E3", 2, 42, "a0", { x: 10, updated: 1000 }),
      );
      const pB = deepFreeze(
        makeElement("E3", 2, 42, "a0", { x: 200, updated: 1000 }),
      );
      const pC = deepFreeze(
        makeElement("E3", 2, 42, "a0", { x: 55, updated: 1000 }),
      );
      const abThenC = reconcileElements(
        reconcileElements([pA], [pB as RemoteExcalidrawElement], emptyState),
        [pC as RemoteExcalidrawElement],
        emptyState,
      );
      const acThenB = reconcileElements(
        reconcileElements([pA], [pC as RemoteExcalidrawElement], emptyState),
        [pB as RemoteExcalidrawElement],
        emptyState,
      );
      const bcThenA = reconcileElements(
        reconcileElements([pB], [pC as RemoteExcalidrawElement], emptyState),
        [pA as RemoteExcalidrawElement],
        emptyState,
      );
      expect(abThenC).toEqual(acThenB);
      expect(acThenB).toEqual(bcThenA);

      // 4. Both non-finite versionNonce (NaN) with differing payloads also converge commutatively
      const nanA = deepFreeze(
        makeElement("E4", 2, Number.NaN, "a0", { x: 10, updated: 1000 }),
      );
      const nanB = deepFreeze(
        makeElement("E4", 2, Number.NaN, "a0", { x: 300, updated: 1000 }),
      );
      const nan12 = reconcileElements(
        [nanA],
        [nanB as RemoteExcalidrawElement],
        emptyState,
      );
      const nan21 = reconcileElements(
        [nanB],
        [nanA as RemoteExcalidrawElement],
        emptyState,
      );
      expect(nan12).toEqual(nan21);

      // 5. Content-identical clone with different property insertion order, -0/+0, and omitted vs undefined prop keeps local === identity (zero churn)
      const localObj = deepFreeze(
        makeElement("E5", 2, 42, "a0", {
          x: -0,
          y: 88,
          updated: 1000,
          customData: { b: 2, a: 1, opt: undefined },
        }),
      );
      const reorderedEntries = Object.entries(localObj).reverse();
      const reorderedRemote = Object.fromEntries(reorderedEntries) as Record<
        string,
        unknown
      >;
      reorderedRemote.x = 0;
      reorderedRemote.customData = { a: 1, b: 2 };
      const identicalMerged = reconcileElements(
        [localObj],
        [reorderedRemote as unknown as RemoteExcalidrawElement],
        emptyState,
      );
      expect(identicalMerged[0]).toBe(localObj);

      // Symbol vs matching string customData must NOT falsely collide as equal
      const symEl = makeElement("E5S", 2, 42, "a0", {
        updated: 1000,
        customData: { v: Symbol("foo") },
      });
      const strEl = makeElement("E5S", 2, 42, "a0", {
        updated: 1000,
        customData: { v: "Symbol(foo)" },
      });
      const sym12 = reconcileElements(
        [symEl],
        [strEl as RemoteExcalidrawElement],
        emptyState,
      );
      const sym21 = reconcileElements(
        [strEl],
        [symEl as RemoteExcalidrawElement],
        emptyState,
      );
      expect(sym12[0]).toBe(sym21[0]);

      // 6. Circular customData in colliding elements does not stack-overflow
      const cycA: Record<string, unknown> = { tag: "a" };
      cycA.self = cycA;
      const cycB: Record<string, unknown> = { tag: "b" };
      cycB.self = cycB;
      const elCycA = makeElement("E6", 2, 42, "a0", {
        updated: 1000,
        customData: cycA,
      });
      const elCycB = makeElement("E6", 2, 42, "a0", {
        updated: 1000,
        customData: cycB,
      });
      const cyc12 = reconcileElements(
        [elCycA],
        [elCycB as RemoteExcalidrawElement],
        emptyState,
      );
      const cyc21 = reconcileElements(
        [elCycB],
        [elCycA as RemoteExcalidrawElement],
        emptyState,
      );
      expect(cyc12[0].customData?.tag).toBe(cyc21[0].customData?.tag);
    });
  });
});
