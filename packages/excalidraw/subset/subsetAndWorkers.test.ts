import { vi } from "vitest";

import { WorkerPool } from "../workers";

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
});
