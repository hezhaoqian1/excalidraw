import { vi } from "vitest";

import { API } from "@excalidraw/excalidraw/tests/helpers/api";
import { getDefaultAppState } from "@excalidraw/excalidraw/appState";

import type {
  ExcalidrawElement,
  FileId,
  FractionalIndex,
} from "@excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";

import {
  isSavedToFirebase,
  saveFilesToFirebase,
  saveToFirebase,
} from "../data/firebase";

import type Portal from "../collab/Portal";
import type { SyncableExcalidrawElement } from "../data";
import type { Socket } from "socket.io-client";

const firebaseMockState = vi.hoisted(() => ({
  shouldFailSdk: true,
  storedDoc: null as Record<string, unknown> | null,
  transactionCount: 0,
}));

vi.mock("@excalidraw/excalidraw/data/encryption", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@excalidraw/excalidraw/data/encryption")
  >();
  return {
    ...actual,
    encryptData: async (_key: string, data: Uint8Array | ArrayBuffer) => ({
      encryptedBuffer:
        data instanceof Uint8Array
          ? data.buffer.slice(
              data.byteOffset,
              data.byteOffset + data.byteLength,
            )
          : data,
      iv: new Uint8Array(12),
    }),
    decryptData: async (_iv: Uint8Array, encrypted: ArrayBuffer | Uint8Array) =>
      encrypted instanceof Uint8Array
        ? encrypted.buffer.slice(
            encrypted.byteOffset,
            encrypted.byteOffset + encrypted.byteLength,
          )
        : encrypted,
  };
});

vi.mock("../data/firebaseSDK", () => {
  if (firebaseMockState.shouldFailSdk) {
    throw new TypeError(
      "Failed to fetch dynamically imported module: http://localhost/assets/firebaseSDK.js",
    );
  }
  return {
    initializeApp: () => ({}),
    getFirestore: () => ({}),
    getStorage: () => ({}),
    Bytes: {
      fromUint8Array: (arr: Uint8Array) => ({
        toUint8Array: () => arr,
      }),
    },
    doc: (_db: unknown, _col: string, id: string) => ({ id }),
    getDoc: async () => ({
      exists: () => firebaseMockState.storedDoc !== null,
      data: () => firebaseMockState.storedDoc,
    }),
    runTransaction: async (
      _db: unknown,
      fn: (tx: {
        get: () => Promise<{
          exists: () => boolean;
          data: () => Record<string, unknown> | null;
        }>;
        set: (_ref: unknown, data: Record<string, unknown>) => void;
        update: (_ref: unknown, data: Record<string, unknown>) => void;
      }) => Promise<unknown>,
    ) => {
      firebaseMockState.transactionCount++;
      return fn({
        get: async () => ({
          exists: () => firebaseMockState.storedDoc !== null,
          data: () => firebaseMockState.storedDoc,
        }),
        set: (_ref, data) => {
          firebaseMockState.storedDoc = data;
        },
        update: (_ref, data) => {
          firebaseMockState.storedDoc = data;
        },
      });
    },
  };
});

describe("saveFilesToFirebase", () => {
  it("should reject when the Firebase SDK fails to load", async () => {
    firebaseMockState.shouldFailSdk = true;
    await expect(
      saveFilesToFirebase({
        prefix: "/files/shareLinks/id",
        files: [{ id: "file" as FileId, buffer: new Uint8Array([1]) }],
      }),
    ).rejects.toThrow();
  });
});

describe("FirebaseSceneVersionCache & isSavedToFirebase", () => {
  it("detects same-version LWW tie-break winners and equal-sum scene changes instead of falsely skipping saveToFirebase", async () => {
    firebaseMockState.shouldFailSdk = false;
    firebaseMockState.storedDoc = null;
    firebaseMockState.transactionCount = 0;

    const fakeSocket = {} as Socket;
    const portal = {
      socket: fakeSocket,
      roomId: "room-57",
      roomKey: "test-room-key",
    } as unknown as Portal;
    const appState: AppState = {
      ...getDefaultAppState(),
      width: 1000,
      height: 800,
      offsetTop: 0,
      offsetLeft: 0,
    };

    const makeSyncable = (
      id: string,
      version: number,
      versionNonce: number,
      x: number,
      index = "a0",
      extra?: Partial<ExcalidrawElement>,
    ) =>
      ({
        ...API.createElement({
          id,
          type: "rectangle",
          x,
          y: 0,
          width: 100,
          height: 60,
          index: index as FractionalIndex,
        }),
        version,
        versionNonce,
        updated: Date.now(),
        ...extra,
      } as unknown as SyncableExcalidrawElement);

    // 1. Peer A saves E(v2, n500, x: 100, boundElements: null)
    const peerALoser = makeSyncable("E", 2, 500, 100, "a0", {
      boundElements: null,
    });
    expect(isSavedToFirebase(portal, [peerALoser])).toBe(false);
    await saveToFirebase(portal, [peerALoser], appState);
    expect(firebaseMockState.transactionCount).toBe(1);

    // Null vs [] boundElements normalization from restoreElements must still count as saved
    expect(isSavedToFirebase(portal, [peerALoser])).toBe(true);
    expect(
      isSavedToFirebase(portal, [{ ...peerALoser, boundElements: [] }]),
    ).toBe(true);

    // 2. Repro A1: Peer A reconciles Peer B's same-version LWW winner E(v2, n100, x: 999)
    //    (getSceneVersion sum is STILL 2!). isSavedToFirebase MUST be false and saveToFirebase MUST persist it.
    const peerBWinner = makeSyncable("E", 2, 100, 999, "a0");
    expect(isSavedToFirebase(portal, [peerBWinner])).toBe(false);

    const storedAfterTie = await saveToFirebase(
      portal,
      [peerBWinner],
      appState,
    );
    expect(storedAfterTie).not.toBeNull();
    expect(firebaseMockState.transactionCount).toBe(2);
    expect(storedAfterTie?.[0]).toMatchObject({
      id: "E",
      x: 999,
      version: 2,
      versionNonce: 100,
    });
    expect(isSavedToFirebase(portal, [peerBWinner])).toBe(true);

    // 3. Equal version sum across different elements (A:v1 + B:v1 sum=2 === E:v2 sum=2) must NOT falsely report saved
    const altA = makeSyncable("ALT_A", 1, 11, 0, "a0");
    const altB = makeSyncable("ALT_B", 1, 22, 120, "a1");
    expect(isSavedToFirebase(portal, [altA, altB])).toBe(false);
  });
});
