import { vi } from "vitest";

import { WorkerPool } from "../workers";

import harfbuzzBindings from "./harfbuzz/harfbuzz-bindings";
import { toBase64 } from "./subset-shared.chunk";

type WorkerMessageHandler = ((event: MessageEvent) => void) | null;
type WorkerErrorHandler = ((event: ErrorEvent) => void) | null;

class MockWorker {
  public onmessage: WorkerMessageHandler = null;
  public onerror: WorkerErrorHandler = null;
  public onmessageerror: WorkerMessageHandler = null;
  public readonly terminate = vi.fn();
  public readonly postMessage = vi.fn();
  public readonly url: URL | string;

  constructor(url: URL | string) {
    this.url = url;
  }
}

describe("subset & WorkerPool hardening (#129)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("toBase64 encodes 250 KB ArrayBuffer without Buffer (browser path) without stack overflow and round-trips byte-for-byte", async () => {
    const size = 250_000;
    const buffer = new ArrayBuffer(size);
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < size; i++) {
      bytes[i] = i % 256;
    }

    vi.stubGlobal("Buffer", undefined);
    try {
      const dataUrl = await toBase64(buffer);
      const prefix = "data:font/woff2;base64,";
      expect(dataUrl.startsWith(prefix)).toBe(true);

      const decoded = globalThis.atob(dataUrl.slice(prefix.length));
      expect(decoded.length).toBe(size);
      for (let i = 0; i < size; i++) {
        if (decoded.charCodeAt(i) !== bytes[i]) {
          throw new Error(
            `Byte mismatch at index ${i}: expected ${
              bytes[i]
            }, got ${decoded.charCodeAt(i)}`,
          );
        }
      }

      // Empty ArrayBuffer also encodes cleanly
      expect(await toBase64(new ArrayBuffer(0))).toBe(prefix);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("WorkerPool terminates and detaches handlers on synchronous postMessage throw without leaking idle worker", async () => {
    const created: MockWorker[] = [];
    class TrackingWorker extends MockWorker {
      constructor(url: URL | string) {
        super(url);
        created.push(this);
        if (created.length === 1) {
          this.postMessage.mockImplementation(() => {
            throw new DOMException("Cannot clone object", "DataCloneError");
          });
        } else {
          this.postMessage.mockImplementation((data: string) => {
            queueMicrotask(() => {
              this.onmessage?.(
                new MessageEvent("message", { data: `ok:${data}` }),
              );
            });
          });
        }
      }
    }
    vi.stubGlobal("Worker", TrackingWorker);

    const pool = WorkerPool.create<string, string>(
      new URL("https://example.com/subset.worker.js"),
      { ttl: 500 },
    );

    try {
      await expect(pool.postMessage("bad", {})).rejects.toThrow(
        "Cannot clone object",
      );
      expect(created).toHaveLength(1);
      const broken = created[0];
      expect(broken.terminate).toHaveBeenCalledTimes(1);
      expect(broken.onmessage).toBeNull();
      expect(broken.onerror).toBeNull();
      expect(broken.onmessageerror).toBeNull();

      // Next request must create a fresh worker instead of reusing the broken one
      const result = await pool.postMessage("good", {});
      expect(result).toBe("ok:good");
      expect(created).toHaveLength(2);
    } finally {
      await pool.clear();
    }
  });

  it("WorkerPool isolates idle worker errors without triggering stale request handlers or clearing healthy idle siblings", async () => {
    const created: MockWorker[] = [];
    class ManualWorker extends MockWorker {
      constructor(url: URL | string) {
        super(url);
        created.push(this);
      }
    }
    vi.stubGlobal("Worker", ManualWorker);

    const pool = WorkerPool.create<string, string>(
      new URL("https://example.com/subset.worker.js"),
      { ttl: 5_000 },
    );

    try {
      const p1 = pool.postMessage("req1", {});
      const p2 = pool.postMessage("req2", {});
      await Promise.resolve();

      expect(created).toHaveLength(2);
      const [w1, w2] = created;

      w1.onmessage?.(new MessageEvent("message", { data: "res1" }));
      w2.onmessage?.(new MessageEvent("message", { data: "res2" }));

      expect(await p1).toBe("res1");
      expect(await p2).toBe("res2");

      // Active request message handler must be detached once worker becomes idle
      expect(w1.onmessage).toBeNull();
      expect(w2.onmessage).toBeNull();

      // Firing onerror on idle w1 must evict & terminate ONLY w1, keeping w2 healthy in pool
      w1.onerror?.(new Event("error") as ErrorEvent);

      expect(w1.terminate).toHaveBeenCalledTimes(1);
      expect(w1.onerror).toBeNull();
      expect(w1.onmessageerror).toBeNull();
      expect(w2.terminate).not.toHaveBeenCalled();

      // Next job reuses healthy idle w2 without spawning a 3rd worker
      const p3 = pool.postMessage("req3", {});
      await Promise.resolve();
      expect(created).toHaveLength(2);
      w2.onmessage?.(new MessageEvent("message", { data: "res3" }));
      expect(await p3).toBe("res3");
    } finally {
      await pool.clear();
    }

    // clear() detaches handlers and terminates remaining idle worker
    const w2 = created[1];
    expect(w2.terminate).toHaveBeenCalledTimes(1);
    expect(w2.onmessage).toBeNull();
    expect(w2.onerror).toBeNull();
    expect(w2.onmessageerror).toBeNull();
  });

  it("WorkerPool rejects immediately on onmessageerror and terminates worker cleanly", async () => {
    const created: MockWorker[] = [];
    class ManualWorker extends MockWorker {
      constructor(url: URL | string) {
        super(url);
        created.push(this);
      }
    }
    vi.stubGlobal("Worker", ManualWorker);

    const pool = WorkerPool.create<string, string>(
      new URL("https://example.com/subset.worker.js"),
      { ttl: 5_000 },
    );

    try {
      const req = pool.postMessage("req", {});
      await Promise.resolve();
      expect(created).toHaveLength(1);
      const w = created[0];
      expect(typeof w.onmessageerror).toBe("function");

      const msgErr = new MessageEvent("messageerror");
      w.onmessageerror?.(msgErr);

      await expect(req).rejects.toBe(msgErr);
      expect(w.terminate).toHaveBeenCalledTimes(1);
      expect(w.onmessage).toBeNull();
      expect(w.onerror).toBeNull();
      expect(w.onmessageerror).toBeNull();
    } finally {
      await pool.clear();
    }
  });

  it("WorkerPool rejects with TTL error on timeout, detaches handlers, and terminates hung worker", async () => {
    vi.useFakeTimers();
    const created: MockWorker[] = [];
    class ManualWorker extends MockWorker {
      constructor(url: URL | string) {
        super(url);
        created.push(this);
      }
    }
    vi.stubGlobal("Worker", ManualWorker);

    const pool = WorkerPool.create<string, string>(
      new URL("https://example.com/subset.worker.js"),
      { ttl: 100 },
    );

    try {
      const req = pool.postMessage("hang", {});
      // Let createWorker() microtask complete so timers are armed
      await Promise.resolve();

      expect(created).toHaveLength(1);
      const w = created[0];

      const assertion = expect(req).rejects.toThrow(
        "Active worker did not respond for 100ms!",
      );
      vi.advanceTimersByTime(100);
      await assertion;

      expect(w.terminate).toHaveBeenCalledTimes(1);
      expect(w.onmessage).toBeNull();
      expect(w.onerror).toBeNull();
      expect(w.onmessageerror).toBeNull();
    } finally {
      await pool.clear();
      vi.useRealTimers();
    }
  });

  it("subset-main clears rejected dynamic import cache so subsequent calls recover cleanly", async () => {
    vi.resetModules();
    let shouldFailSharedImport = true;
    const mockSubsetToBase64 = vi.fn(
      async () => "data:font/woff2;base64,RECOVERED",
    );

    vi.doMock("./subset-shared.chunk", () => {
      if (shouldFailSharedImport) {
        throw new Error("transient shared chunk error");
      }
      return {
        Commands: { Subset: "SUBSET" } as const,
        subsetToBase64: mockSubsetToBase64,
        toBase64: vi.fn(async () => "data:font/woff2;base64,RECOVERED"),
      };
    });

    try {
      const { subsetWoff2GlyphsByCodepoints } = await import("./subset-main");

      // First call fails while loading shared chunk
      await expect(
        subsetWoff2GlyphsByCodepoints(new ArrayBuffer(8), [65]),
      ).rejects.toThrow();

      // Recover chunk import WITHOUT reloading subset-main module:
      // cache slot must have been cleared on rejection!
      shouldFailSharedImport = false;
      const result = await subsetWoff2GlyphsByCodepoints(new ArrayBuffer(8), [
        65,
      ]);
      expect(result).toBe("data:font/woff2;base64,RECOVERED");
      expect(mockSubsetToBase64).toHaveBeenCalledTimes(1);
    } finally {
      vi.doUnmock("./subset-shared.chunk");
      vi.resetModules();
    }
  });

  describe("Font embedding pipeline optimization", () => {
    it("subset-main creates WorkerPool with ttl >= 10_000 so cold 1,500ms WASM boot resolves without timing out or disabling workers", async () => {
      vi.useFakeTimers();
      vi.resetModules();

      const created: MockWorker[] = [];
      const responsePayload = new Uint8Array([1, 2, 3, 4]).buffer;

      class SlowColdBootWorker extends MockWorker {
        constructor(url: URL | string) {
          super(url);
          created.push(this);
          this.postMessage.mockImplementation(() => {
            setTimeout(() => {
              this.onmessage?.(
                new MessageEvent("message", {
                  data: responsePayload.slice(0),
                }),
              );
            }, 1_500);
          });
        }
      }

      vi.stubGlobal("Worker", SlowColdBootWorker);
      const mockSubsetToBase64 = vi.fn(
        async () => "data:font/woff2;base64,MAIN_THREAD_FALLBACK",
      );
      const mockToBase64 = vi.fn(
        async () => "data:font/woff2;base64,WORKER_OK",
      );

      vi.doMock("./subset-worker.chunk", () => ({
        WorkerUrl: new URL("https://example.com/subset.worker.js"),
      }));
      vi.doMock("./subset-shared.chunk", () => ({
        Commands: { Subset: "SUBSET" } as const,
        subsetToBase64: mockSubsetToBase64,
        toBase64: mockToBase64,
      }));

      const { WorkerPool: FreshWorkerPool } = await import("../workers");
      const createSpy = vi.spyOn(FreshWorkerPool, "create");
      try {
        const { subsetWoff2GlyphsByCodepoints } = await import("./subset-main");

        // Call 1: takes 1,500ms (exceeds old 1,000ms default TTL)
        const pending1 = subsetWoff2GlyphsByCodepoints(new ArrayBuffer(8), [
          65,
        ]);
        await vi.advanceTimersByTimeAsync(1_500);
        const result1 = await pending1;

        expect(result1).toBe("data:font/woff2;base64,WORKER_OK");
        expect(mockSubsetToBase64).not.toHaveBeenCalled();
        expect(created).toHaveLength(1);
        expect(created[0].terminate).not.toHaveBeenCalled();

        expect(createSpy).toHaveBeenCalledTimes(1);
        const passedOptions = createSpy.mock.calls[0][1];
        expect(passedOptions?.ttl).toBeGreaterThanOrEqual(10_000);

        // Call 2: worker stays warm (still within 10s TTL) and is reused without spawning a 2nd worker
        const pending2 = subsetWoff2GlyphsByCodepoints(new ArrayBuffer(8), [
          66,
        ]);
        await vi.advanceTimersByTimeAsync(1_500);
        const result2 = await pending2;

        expect(result2).toBe("data:font/woff2;base64,WORKER_OK");
        expect(created).toHaveLength(1);
        expect(mockSubsetToBase64).not.toHaveBeenCalled();

        // After 10s of inactivity, idle worker is cleanly released
        await vi.advanceTimersByTimeAsync(10_000);
        expect(created[0].terminate).toHaveBeenCalledTimes(1);
      } finally {
        vi.doUnmock("./subset-worker.chunk");
        vi.doUnmock("./subset-shared.chunk");
        vi.resetModules();
        vi.useRealTimers();
      }
    });

    it("woff2-loader writes vector bytes directly to Uint8Array and always calls vector.delete() on success and throw", async () => {
      vi.resetModules();

      const decBytes = [0x77, 0x4f, 0x46, 0x32, 0x00, 0xff];
      const decDelete = vi.fn();
      const encDelete = vi.fn();

      vi.doMock("./woff2/woff2-wasm", () => ({
        default: new Uint8Array([0, 97, 115, 109]),
      }));
      vi.doMock("./woff2/woff2-bindings", () => ({
        default: () =>
          Promise.resolve({
            woff2Dec: () => ({
              size: () => decBytes.length,
              get: (i: number) => decBytes[i],
              delete: decDelete,
            }),
            woff2Enc: () => ({
              size: () => 4,
              get: (i: number) => {
                if (i === 1) {
                  throw new Error("emscripten vector read error");
                }
                return 0x42;
              },
              delete: encDelete,
            }),
          }),
      }));

      try {
        const { default: loadWoff2 } = await import("./woff2/woff2-loader");
        const woff2 = await loadWoff2();

        const decoded = woff2.decompress(new ArrayBuffer(4));
        expect(decoded).toBeInstanceOf(Uint8Array);
        expect(Array.from(decoded)).toEqual(decBytes);
        expect(decDelete).toHaveBeenCalledTimes(1);

        expect(() => woff2.compress(new ArrayBuffer(4))).toThrow(
          "emscripten vector read error",
        );
        expect(encDelete).toHaveBeenCalledTimes(1);
      } finally {
        vi.doUnmock("./woff2/woff2-wasm");
        vi.doUnmock("./woff2/woff2-bindings");
        vi.resetModules();
      }
    });

    it("woff2-loader rejects and clears loadedWasm when Emscripten triggers async onAbort (#139c)", async () => {
      vi.resetModules();
      let attempts = 0;

      vi.doMock("./woff2/woff2-wasm", () => ({
        default: new Uint8Array([0, 97, 115, 109]),
      }));
      vi.doMock("./woff2/woff2-bindings", () => ({
        default: (opts: { onAbort?: (reason: unknown) => void }) => {
          attempts++;
          if (attempts === 1) {
            // Simulate Emscripten legacy 1-arg pseudo-thenable: async WebAssembly.instantiate
            // failure invokes opts.onAbort(reason) and NEVER fires .then(onFulfilled).
            queueMicrotask(() => {
              opts.onAbort?.("wasm instantiate aborted by CSP");
            });
            return { then: () => {} };
          }
          return {
            then: (
              onFulfilled: (mod: {
                woff2Enc: () => {
                  size: () => number;
                  get: (i: number) => number;
                  delete: () => void;
                };
                woff2Dec: () => {
                  size: () => number;
                  get: (i: number) => number;
                  delete: () => void;
                };
              }) => void,
            ) => {
              onFulfilled({
                woff2Enc: () => ({
                  size: () => 1,
                  get: () => 0x55,
                  delete: vi.fn(),
                }),
                woff2Dec: () => ({
                  size: () => 1,
                  get: () => 0xaa,
                  delete: vi.fn(),
                }),
              });
            },
          };
        },
      }));

      try {
        const { default: loadWoff2 } = await import("./woff2/woff2-loader");
        const firstAttempt = Promise.race([
          loadWoff2(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("HUNG_FOREVER")), 100),
          ),
        ]);
        await expect(firstAttempt).rejects.toThrow(
          "wasm instantiate aborted by CSP",
        );

        // Second call must retry (loadedWasm was reset, not poisoned with a hung Promise)
        const recovered = await loadWoff2();
        expect(attempts).toBe(2);
        expect(Array.from(recovered.decompress(new ArrayBuffer(1)))).toEqual([
          0xaa,
        ]);
      } finally {
        vi.doUnmock("./woff2/woff2-wasm");
        vi.doUnmock("./woff2/woff2-bindings");
        vi.resetModules();
      }
    });

    it("harfbuzz-bindings refreshes heapu8 view when WASM linear memory grows during malloc and hb_subset_or_fail", () => {
      const initialBuffer = new ArrayBuffer(32);
      const staleHeapU8 = new Uint8Array(initialBuffer);

      let postMallocBuffer: ArrayBuffer | null = null;
      const expectedFontInput = new Uint8Array([0x11, 0x22, 0x33, 0x44]);
      const expectedSubsetOutput = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);

      const mockWasm = {
        memory: { buffer: initialBuffer },
        hb_subset_input_create_or_fail: () => 1,
        malloc: () => {
          // Simulate WASM memory.grow() detaching/replacing the buffer during malloc
          postMallocBuffer = new ArrayBuffer(128);
          mockWasm.memory.buffer = postMallocBuffer;
          return 16;
        },
        hb_blob_create: () => 2,
        hb_face_create: () => 3,
        hb_blob_destroy: vi.fn(),
        hb_subset_input_set: () => 4,
        hb_set_clear: vi.fn(),
        hb_set_invert: vi.fn(),
        hb_subset_input_unicode_set: () => 5,
        hb_set_add: vi.fn(),
        hb_subset_or_fail: () => {
          // Verify input font bytes were written to the post-malloc grown buffer
          const postMallocView = new Uint8Array(postMallocBuffer!);
          expect(Array.from(postMallocView.subarray(16, 20))).toEqual(
            Array.from(expectedFontInput),
          );

          // Simulate a second WASM memory.grow() during subsetting
          const postSubsetBuffer = new ArrayBuffer(256);
          new Uint8Array(postSubsetBuffer).set(expectedSubsetOutput, 64);
          mockWasm.memory.buffer = postSubsetBuffer;
          return 6;
        },
        hb_subset_input_destroy: vi.fn(),
        hb_face_reference_blob: () => 7,
        hb_blob_get_data: () => 64,
        hb_blob_get_length: () => expectedSubsetOutput.length,
        hb_face_destroy: vi.fn(),
        free: vi.fn(),
      };

      const subsetBytes = harfbuzzBindings.subset(
        mockWasm,
        staleHeapU8,
        expectedFontInput.buffer,
        new Set([65]),
      );

      expect(Array.from(subsetBytes)).toEqual(Array.from(expectedSubsetOutput));
      // Normal path must free every handle exactly once with zero double-frees
      expect(mockWasm.hb_blob_destroy.mock.calls).toEqual([[2], [7]]);
      expect(mockWasm.hb_face_destroy.mock.calls).toEqual([[6], [3]]);
      expect(mockWasm.hb_subset_input_destroy.mock.calls).toEqual([[1]]);
      expect(mockWasm.free.mock.calls).toEqual([[16]]);
    });

    it("harfbuzz-bindings guards malloc === 0 OOM and frees all allocated handles on throws without double-free", () => {
      const createBaseMockWasm = (buffer = new ArrayBuffer(128)) => ({
        memory: { buffer },
        hb_subset_input_create_or_fail: vi.fn(() => 11),
        malloc: vi.fn(() => 16),
        hb_blob_create: vi.fn(() => 22),
        hb_face_create: vi.fn(() => 33),
        hb_blob_destroy: vi.fn(),
        hb_subset_input_set: vi.fn(() => 44),
        hb_set_clear: vi.fn(),
        hb_set_invert: vi.fn(),
        hb_subset_input_unicode_set: vi.fn(() => 55),
        hb_set_add: vi.fn(),
        hb_subset_or_fail: vi.fn(() => 66),
        hb_subset_input_destroy: vi.fn(),
        hb_face_reference_blob: vi.fn(() => 77),
        hb_blob_get_data: vi.fn(() => 64),
        hb_blob_get_length: vi.fn(() => 4),
        hb_face_destroy: vi.fn(),
        free: vi.fn(),
      });

      const nonEmptyFont = new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd]);

      // Case 1: malloc returns 0 on non-empty font -> throws without writing heapu8[0], destroys input, never calls free(0)
      const oomBuffer = new ArrayBuffer(32);
      const oomHeap = new Uint8Array(oomBuffer);
      const oomWasm = createBaseMockWasm(oomBuffer);
      oomWasm.malloc.mockReturnValue(0);

      expect(() =>
        harfbuzzBindings.subset(
          oomWasm,
          oomHeap,
          nonEmptyFont.buffer,
          new Set([65]),
        ),
      ).toThrow(/malloc/i);
      expect(Array.from(oomHeap.subarray(0, 4))).toEqual([0, 0, 0, 0]);
      expect(oomWasm.hb_subset_input_destroy.mock.calls).toEqual([[11]]);
      expect(oomWasm.free).not.toHaveBeenCalled();
      expect(oomWasm.hb_blob_destroy).not.toHaveBeenCalled();
      expect(oomWasm.hb_face_destroy).not.toHaveBeenCalled();

      // Case 2: throw inside hb_subset_or_fail -> frees input, face, and fontBuffer (blob already destroyed once)
      const subsetThrowWasm = createBaseMockWasm();
      subsetThrowWasm.hb_subset_or_fail.mockImplementation(() => {
        throw new Error("wasm trap in hb_subset_or_fail");
      });

      expect(() =>
        harfbuzzBindings.subset(
          subsetThrowWasm,
          new Uint8Array(subsetThrowWasm.memory.buffer),
          nonEmptyFont.buffer,
          new Set([65]),
        ),
      ).toThrow("wasm trap in hb_subset_or_fail");
      expect(subsetThrowWasm.hb_blob_destroy.mock.calls).toEqual([[22]]);
      expect(subsetThrowWasm.hb_subset_input_destroy.mock.calls).toEqual([
        [11],
      ]);
      expect(subsetThrowWasm.hb_face_destroy.mock.calls).toEqual([[33]]);
      expect(subsetThrowWasm.free.mock.calls).toEqual([[16]]);

      // Case 3: throw inside hb_face_reference_blob -> frees subset, face, and fontBuffer with zero double-frees
      const refBlobThrowWasm = createBaseMockWasm();
      refBlobThrowWasm.hb_face_reference_blob.mockImplementation(() => {
        throw new Error("wasm trap in hb_face_reference_blob");
      });

      expect(() =>
        harfbuzzBindings.subset(
          refBlobThrowWasm,
          new Uint8Array(refBlobThrowWasm.memory.buffer),
          nonEmptyFont.buffer,
          new Set([65]),
        ),
      ).toThrow("wasm trap in hb_face_reference_blob");
      expect(refBlobThrowWasm.hb_blob_destroy.mock.calls).toEqual([[22]]);
      expect(refBlobThrowWasm.hb_subset_input_destroy.mock.calls).toEqual([
        [11],
      ]);
      expect(refBlobThrowWasm.hb_face_destroy.mock.calls).toEqual([[66], [33]]);
      expect(refBlobThrowWasm.free.mock.calls).toEqual([[16]]);
    });
  });
});
