import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import {
  createRedoAction,
  createUndoAction,
} from "@excalidraw/excalidraw/actions/actionHistory";
import { syncInvalidIndices } from "@excalidraw/element";
import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { act, render, waitFor } from "@excalidraw/excalidraw/tests/test-utils";
import { vi } from "vitest";

import { StoreIncrement } from "@excalidraw/element";

import type { DurableIncrement, EphemeralIncrement } from "@excalidraw/element";
import type {
  ExcalidrawElement,
  FractionalIndex,
  OrderedExcalidrawElement,
} from "@excalidraw/element/types";
import type {
  ReconciledExcalidrawElement,
  RemoteExcalidrawElement,
} from "@excalidraw/excalidraw/data/reconcile";

import { WS_SUBTYPES } from "../app_constants";

import ExcalidrawApp from "../App";

const { h } = window;

Object.defineProperty(window, "crypto", {
  value: {
    getRandomValues: (arr: number[]) =>
      arr.forEach((v, i) => (arr[i] = Math.floor(Math.random() * 256))),
    subtle: {
      generateKey: () => {},
      exportKey: () => ({ k: "sTdLvMC_M3V8_vGa3UVRDg" }),
    },
  },
});

vi.mock("../../excalidraw-app/data/firebase.ts", () => {
  const loadFromFirebase = async () => null;
  const saveToFirebase = () => {};
  const isSavedToFirebase = () => true;
  const loadFilesFromFirebase = async () => ({
    loadedFiles: [],
    erroredFiles: [],
  });
  const saveFilesToFirebase = async () => ({
    savedFiles: new Map(),
    erroredFiles: new Map(),
  });

  return {
    loadFromFirebase,
    saveToFirebase,
    isSavedToFirebase,
    loadFilesFromFirebase,
    saveFilesToFirebase,
  };
});

vi.mock("socket.io-client", () => {
  return {
    default: () => {
      return {
        close: () => {},
        on: () => {},
        once: () => {},
        off: () => {},
        emit: () => {},
      };
    },
  };
});

/**
 * These test would deserve to be extended by testing collab with (at least) two clients simultanouesly,
 * while having access to both scenes, appstates stores, histories and etc.
 * i.e. multiplayer history tests could be a good first candidate, as we could test both history stacks simultaneously.
 */
describe("collaboration", () => {
  it("should emit two ephemeral increments even though updates get batched", async () => {
    const durableIncrements: DurableIncrement[] = [];
    const ephemeralIncrements: EphemeralIncrement[] = [];

    await render(<ExcalidrawApp />);

    h.store.onStoreIncrementEmitter.on((increment) => {
      if (StoreIncrement.isDurable(increment)) {
        durableIncrements.push(increment);
      } else {
        ephemeralIncrements.push(increment);
      }
    });

    // eslint-disable-next-line dot-notation
    expect(h.store["scheduledMicroActions"].length).toBe(0);
    expect(durableIncrements.length).toBe(0);
    expect(ephemeralIncrements.length).toBe(0);

    const rectProps = {
      type: "rectangle",
      id: "A",
      height: 200,
      width: 100,
      x: 0,
      y: 0,
    } as const;

    const rect = API.createElement({ ...rectProps });

    API.updateScene({
      elements: [rect],
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    await waitFor(() => {
      // expect(commitSpy).toHaveBeenCalledTimes(1);
      expect(durableIncrements.length).toBe(1);
    });

    // simulate two batched remote updates
    act(() => {
      h.app.updateScene({
        elements: [newElementWith(h.elements[0], { x: 100 })],
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      h.app.updateScene({
        elements: [newElementWith(h.elements[0], { x: 200 })],
        captureUpdate: CaptureUpdateAction.NEVER,
      });

      // we scheduled two micro actions,
      // which confirms they are going to be executed as part of one batched component update
      // eslint-disable-next-line dot-notation
      expect(h.store["scheduledMicroActions"].length).toBe(2);
    });

    await waitFor(() => {
      // altough the updates get batched,
      // we expect two ephemeral increments for each update,
      // and each such update should have the expected change
      expect(ephemeralIncrements.length).toBe(2);
      expect(ephemeralIncrements[0].change.elements.A).toEqual(
        expect.objectContaining({ x: 100 }),
      );
      expect(ephemeralIncrements[1].change.elements.A).toEqual(
        expect.objectContaining({ x: 200 }),
      );
      // eslint-disable-next-line dot-notation
      expect(h.store["scheduledMicroActions"].length).toBe(0);
    });
  });

  it("should allow to undo / redo even on force-deleted elements", async () => {
    await render(<ExcalidrawApp />);
    const rect1Props = {
      type: "rectangle",
      id: "A",
      height: 200,
      width: 100,
    } as const;

    const rect2Props = {
      type: "rectangle",
      id: "B",
      width: 100,
      height: 200,
    } as const;

    const rect1 = API.createElement({ ...rect1Props });
    const rect2 = API.createElement({ ...rect2Props });

    API.updateScene({
      elements: syncInvalidIndices([rect1, rect2]),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    API.updateScene({
      elements: syncInvalidIndices([
        rect1,
        newElementWith(h.elements[1], { isDeleted: true }),
      ]),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });

    await waitFor(() => {
      expect(API.getUndoStack().length).toBe(2);
      expect(API.getSnapshot()).toEqual([
        expect.objectContaining(rect1Props),
        expect.objectContaining({ ...rect2Props, isDeleted: true }),
      ]);
      expect(h.elements).toEqual([
        expect.objectContaining(rect1Props),
        expect.objectContaining({ ...rect2Props, isDeleted: true }),
      ]);
    });

    // one form of force deletion happens when starting the collab, not to sync potentially sensitive data into the server
    window.collab.startCollaboration(null);

    await waitFor(() => {
      expect(API.getUndoStack().length).toBe(2);
      // we never delete from the local snapshot as it is used for correct diff calculation
      expect(API.getSnapshot()).toEqual([
        expect.objectContaining(rect1Props),
        expect.objectContaining({ ...rect2Props, isDeleted: true }),
      ]);
      expect(h.elements).toEqual([expect.objectContaining(rect1Props)]);
    });

    const undoAction = createUndoAction(h.history);
    act(() => h.app.actionManager.executeAction(undoAction));

    // with explicit undo (as addition) we expect our item to be restored from the snapshot!
    await waitFor(() => {
      expect(API.getUndoStack().length).toBe(1);
      expect(API.getRedoStack().length).toBe(1);
      expect(API.getSnapshot()).toEqual([
        expect.objectContaining(rect1Props),
        expect.objectContaining({ ...rect2Props, isDeleted: false }),
      ]);
      expect(h.elements).toEqual([
        expect.objectContaining(rect1Props),
        expect.objectContaining({ ...rect2Props, isDeleted: false }),
      ]);
    });

    // simulate force deleting the element remotely
    API.updateScene({
      elements: syncInvalidIndices([rect1]),
      captureUpdate: CaptureUpdateAction.NEVER,
    });

    await waitFor(() => {
      expect(API.getUndoStack().length).toBe(1);
      expect(API.getRedoStack().length).toBe(1);
      expect(API.getSnapshot()).toEqual([
        expect.objectContaining(rect1Props),
        expect.objectContaining({ ...rect2Props, isDeleted: true }),
      ]);
      expect(h.elements).toEqual([expect.objectContaining(rect1Props)]);
    });

    const redoAction = createRedoAction(h.history);
    act(() => h.app.actionManager.executeAction(redoAction));

    // with explicit redo (as removal) we again restore the element from the snapshot!
    await waitFor(() => {
      expect(API.getUndoStack().length).toBe(2);
      expect(API.getRedoStack().length).toBe(0);
      expect(API.getSnapshot()).toEqual([
        expect.objectContaining(rect1Props),
        expect.objectContaining({ ...rect2Props, isDeleted: true }),
      ]);
      expect(h.elements).toEqual([
        expect.objectContaining(rect1Props),
        expect.objectContaining({ ...rect2Props, isDeleted: true }),
      ]);
    });
  });

  it("does not forge version++ on same-version LWW tie-break in Collab._reconcileElements so subsequent real v+1 edits never roll back", async () => {
    const { container } = await render(<ExcalidrawApp />);
    const ownerWindow = container.ownerDocument.defaultView! as unknown as {
      collab: {
        _reconcileElements: (
          remoteElements: readonly RemoteExcalidrawElement[],
        ) => ReconciledExcalidrawElement[];
        handleRemoteSceneUpdate: (
          elements: ReconciledExcalidrawElement[],
        ) => void;
      };
    };

    const localR1 = {
      ...API.createElement({
        id: "R1",
        type: "rectangle",
        x: 100,
        y: 50,
        width: 120,
        height: 80,
        index: "a0" as FractionalIndex,
      }),
      version: 2,
      versionNonce: 500,
    };

    API.updateScene({
      elements: [localR1],
      captureUpdate: CaptureUpdateAction.NEVER,
    });

    // Remote peer wins same-version tie-break with lower versionNonce (100 < 500)
    const remoteTieWinner = {
      ...localR1,
      x: 999,
      version: 2,
      versionNonce: 100,
    } as unknown as RemoteExcalidrawElement;

    const reconciled = ownerWindow.collab._reconcileElements([remoteTieWinner]);

    // Must preserve remote winner's exact version (2) and versionNonce (100) — NO forged v3!
    expect(reconciled).toHaveLength(1);
    expect(reconciled[0]).toMatchObject({
      id: "R1",
      x: 999,
      version: 2,
      versionNonce: 100,
    });

    act(() => {
      ownerWindow.collab.handleRemoteSceneUpdate(reconciled);
    });

    await waitFor(() => {
      expect(h.elements[0]).toMatchObject({
        id: "R1",
        x: 999,
        version: 2,
        versionNonce: 100,
      });
      expect(h.store.snapshot.elements.get("R1")).toMatchObject({
        id: "R1",
        x: 999,
        version: 2,
        versionNonce: 100,
      });
    });

    // Real concurrent v3 edit from the remote peer (even with max versionNonce) must ALWAYS win
    const realV3Edit = {
      ...remoteTieWinner,
      x: 1200,
      version: 3,
      versionNonce: 2_000_000_000,
    } as unknown as RemoteExcalidrawElement;

    const afterRealV3 = ownerWindow.collab._reconcileElements([realV3Edit]);
    expect(afterRealV3[0]).toMatchObject({
      id: "R1",
      x: 1200,
      version: 3,
      versionNonce: 2_000_000_000,
    });
  });

  it("broadcasts lower-version-sum scene imports and relays same-version LWW/re-indexed deltas without echoing received updates", async () => {
    const { container } = await render(<ExcalidrawApp />);
    const ownerWindow = container.ownerDocument.defaultView! as unknown as {
      collab: {
        portal: {
          broadcastScene: (
            updateType: typeof WS_SUBTYPES.INIT | typeof WS_SUBTYPES.UPDATE,
            elements: readonly OrderedExcalidrawElement[],
            syncAll: boolean,
          ) => Promise<void>;
          _broadcastSocketData: (
            data: {
              type: string;
              payload: { elements: readonly ExcalidrawElement[] };
            },
            volatile?: boolean,
          ) => Promise<void>;
        };
        _reconcileElements: (
          remoteElements: readonly RemoteExcalidrawElement[],
        ) => ReconciledExcalidrawElement[];
        broadcastElements: (
          elements: readonly OrderedExcalidrawElement[],
        ) => void;
        queueBroadcastAllElements: { cancel?: () => void };
      };
    };

    const { collab } = ownerWindow;
    const broadcastedPayloads: (readonly ExcalidrawElement[])[] = [];
    const socketSpy = vi
      .spyOn(collab.portal, "_broadcastSocketData")
      .mockImplementation(async (data) => {
        if (data.type === WS_SUBTYPES.UPDATE) {
          broadcastedPayloads.push(data.payload.elements);
        }
      });

    try {
      // 1. Live room starts at high sceneVersion sum (50 = 5 elements * v10)
      const highVersionElements: OrderedExcalidrawElement[] = Array.from(
        { length: 5 },
        (_, i) =>
          ({
            ...API.createElement({
              id: `HIGH_${i}`,
              type: "rectangle",
              x: i * 100,
              y: 0,
            }),
            index: `a${i}` as FractionalIndex,
            version: 10,
            versionNonce: 100 + i,
          } as OrderedExcalidrawElement),
      );

      collab.broadcastElements(highVersionElements);
      expect(broadcastedPayloads).toHaveLength(1);
      expect(broadcastedPayloads[0]).toHaveLength(5);

      // Identical scene must NOT re-broadcast
      collab.broadcastElements(highVersionElements);
      expect(broadcastedPayloads).toHaveLength(1);

      // 2. Repro B: importing a local .excalidraw file with LOWER version sum (2 <= 50)
      //    MUST still broadcast immediately instead of silently freezing peers
      const importedElements: OrderedExcalidrawElement[] = [
        {
          ...API.createElement({
            id: "IMP_1",
            type: "rectangle",
            x: 10,
            y: 10,
          }),
          index: "a0" as FractionalIndex,
          version: 1,
          versionNonce: 1001,
        } as OrderedExcalidrawElement,
        {
          ...API.createElement({
            id: "IMP_2",
            type: "ellipse",
            x: 150,
            y: 10,
          }),
          index: "a1" as FractionalIndex,
          version: 1,
          versionNonce: 1002,
        } as OrderedExcalidrawElement,
      ];

      collab.broadcastElements(importedElements);
      expect(broadcastedPayloads).toHaveLength(2);
      expect(broadcastedPayloads[1].map((el) => el.id)).toEqual([
        "IMP_1",
        "IMP_2",
      ]);

      // 3. Repro A2: Portal incremental delta broadcast must relay same-version LWW
      //    tie-break winners and deterministically re-indexed elements, without re-sending unchanged ones
      const localE: OrderedExcalidrawElement = {
        ...API.createElement({
          id: "TIE_E",
          type: "rectangle",
          x: 20,
          y: 20,
        }),
        index: "a0" as FractionalIndex,
        version: 2,
        versionNonce: 500,
      } as OrderedExcalidrawElement;
      await collab.portal.broadcastScene(WS_SUBTYPES.UPDATE, [localE], false);
      expect(broadcastedPayloads[broadcastedPayloads.length - 1]).toHaveLength(
        1,
      );

      // Same-version lower-versionNonce winner (version still 2, versionNonce 100)
      const winnerE: OrderedExcalidrawElement = {
        ...localE,
        x: 777,
        version: 2,
        versionNonce: 100,
      };
      await collab.portal.broadcastScene(WS_SUBTYPES.UPDATE, [winnerE], false);
      const afterTie = broadcastedPayloads[broadcastedPayloads.length - 1];
      expect(afterTie.map((el) => el.id)).toEqual(["TIE_E"]);
      expect(afterTie[0]).toMatchObject({
        id: "TIE_E",
        x: 777,
        version: 2,
        versionNonce: 100,
      });

      // Re-sending identical winnerE must emit 0 delta elements
      await collab.portal.broadcastScene(WS_SUBTYPES.UPDATE, [winnerE], false);
      expect(broadcastedPayloads[broadcastedPayloads.length - 1]).toEqual([]);

      // Deterministic re-indexing at same (version, versionNonce) must also be relayed once
      const reindexedE: OrderedExcalidrawElement = {
        ...winnerE,
        index: "a1" as FractionalIndex,
      };
      await collab.portal.broadcastScene(
        WS_SUBTYPES.UPDATE,
        [reindexedE],
        false,
      );
      expect(
        broadcastedPayloads[broadcastedPayloads.length - 1].map((el) => el.id),
      ).toEqual(["TIE_E"]);

      // 4. Zero echo loop: receiving remote tie-break via _reconcileElements followed by
      //    broadcastElements(reconciled) must NOT immediately echo back
      API.updateScene({
        elements: [localE],
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      const countBeforeReconcile = broadcastedPayloads.length;
      const reconciled = collab._reconcileElements([
        winnerE as unknown as RemoteExcalidrawElement,
      ]);
      collab.broadcastElements(reconciled);
      expect(broadcastedPayloads.length).toBe(countBeforeReconcile);
    } finally {
      collab.queueBroadcastAllElements.cancel?.();
      socketSpy.mockRestore();
    }
  });
});
