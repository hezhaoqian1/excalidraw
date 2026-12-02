import { describe, expect, it, vi } from "vitest";

import { Emitter } from "../src/emitter";
import { PromisePool } from "../src/promise-pool";

const createDeferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe("Wave 13 #121: Emitter hardening", () => {
  it("detaches once() handler before invoking it so a throw does not leak the subscription", () => {
    const emitter = new Emitter<[number]>();
    let calls = 0;
    const throwingHandler = () => {
      calls += 1;
      throw new Error("boom");
    };

    emitter.once(throwingHandler);
    expect(emitter.subscribers).toHaveLength(1);

    expect(() => emitter.trigger(1)).toThrow("boom");
    expect(calls).toBe(1);
    expect(emitter.subscribers).toHaveLength(0);

    // Subsequent trigger must NOT invoke the detached once handler again
    expect(() => emitter.trigger(2)).not.toThrow();
    expect(calls).toBe(1);
  });

  it("prevents synchronous re-entrant trigger() inside a once() handler from recursing", () => {
    const emitter = new Emitter<[number]>();
    const received: number[] = [];

    emitter.once((value) => {
      received.push(value);
      emitter.trigger(value + 1);
    });

    emitter.trigger(1);

    expect(received).toEqual([1]);
    expect(emitter.subscribers).toHaveLength(0);
  });

  it("does not clobber a separate on(fn) when once(fn) fires, supports off(fn) on pending once(), and ignores empty once()", () => {
    const emitter = new Emitter<[string]>();

    // Empty once() adds 0 subscribers and returns a safe no-op
    const emptyDetach = emitter.once();
    expect(emitter.subscribers).toHaveLength(0);
    expect(() => emptyDetach()).not.toThrow();

    // Separate on(fn) + once(fn) on the exact same callback
    const calls: string[] = [];
    const shared = (v: string) => {
      calls.push(v);
    };
    emitter.on(shared);
    emitter.once(shared);

    emitter.trigger("first");
    expect(calls).toEqual(["first", "first"]);
    expect(emitter.subscribers).toHaveLength(1);

    // Persistent on(shared) MUST still be active after once(shared) detached
    emitter.trigger("second");
    expect(calls).toEqual(["first", "first", "second"]);

    // off(fn) removes pending once(fn) as well as on(fn)
    const pendingOnce = vi.fn();
    emitter.once(pendingOnce);
    emitter.off(pendingOnce);
    expect(emitter.subscribers).toHaveLength(1); // only `shared` remains
    emitter.trigger("third");
    expect(pendingOnce).not.toHaveBeenCalled();

    // off(h1) on multi-handler once(h1, h2) prunes h1 while keeping h2 pending
    const h1 = vi.fn();
    const h2 = vi.fn();
    emitter.once(h1, h2);
    emitter.off(h1);
    emitter.trigger("fourth");
    expect(h1).not.toHaveBeenCalled();
    expect(h2).toHaveBeenCalledTimes(1);
    expect(h2).toHaveBeenCalledWith("fourth");

    // And h2 does not fire again
    emitter.trigger("fifth");
    expect(h2).toHaveBeenCalledTimes(1);
  });

  it("handles duplicate on(fn) registrations with idempotent per-registration unsubscribe", () => {
    const emitter = new Emitter<[number]>();
    const fn = vi.fn();

    const unsubA = emitter.on(fn);
    const unsubB = emitter.on(fn);
    expect(emitter.subscribers).toHaveLength(2);

    // Calling unsubA twice removes only A and leaves B intact
    unsubA();
    unsubA();
    expect(emitter.subscribers).toHaveLength(1);

    emitter.trigger(10);
    expect(fn).toHaveBeenCalledTimes(1);

    // After off(fn) + re-subscribing C, calling stale unsubB must NOT remove C
    emitter.off(fn);
    expect(emitter.subscribers).toHaveLength(0);
    const unsubC = emitter.on(fn);
    unsubB();
    expect(emitter.subscribers).toHaveLength(1);

    emitter.trigger(20);
    expect(fn).toHaveBeenCalledTimes(2);

    unsubC();
    expect(emitter.subscribers).toHaveLength(0);
  });

  it("snapshots trigger() safely: ignores newly added handlers, skips removed/cleared handlers, and preserves remaining duplicate on(fn)", () => {
    // 1. Newly added handler during trigger() does not run in-flight, runs on next trigger()
    const emitter1 = new Emitter<[string]>();
    const order: string[] = [];
    const h3 = (v: string) => order.push(`h3:${v}`);
    emitter1.on((v) => {
      order.push(`h1:${v}`);
      emitter1.on(h3);
    });
    emitter1.on((v) => order.push(`h2:${v}`));

    emitter1.trigger("t1");
    expect(order).toEqual(["h1:t1", "h2:t1"]);

    emitter1.trigger("t2");
    expect(order).toEqual(["h1:t1", "h2:t1", "h1:t2", "h2:t2", "h3:t2"]);

    // 2. Handler unsubscribed via unsub() or clear() during trigger() is skipped
    const emitter2 = new Emitter<[string]>();
    const skipped = vi.fn();
    let unsubSkipped: () => void = () => {};
    emitter2.on(() => {
      unsubSkipped();
    });
    unsubSkipped = emitter2.on(skipped);

    emitter2.trigger("go");
    expect(skipped).not.toHaveBeenCalled();

    const emitter3 = new Emitter<[string]>();
    const clearedTarget = vi.fn();
    emitter3.on(() => {
      emitter3.clear();
    });
    emitter3.on(clearedTarget);
    emitter3.trigger("go");
    expect(clearedTarget).not.toHaveBeenCalled();

    // 3. Duplicate on(fn): unsubA() inside 1st call still runs B; unsubB() inside 1st call skips B
    const emitter4 = new Emitter<[number]>();
    let unsubA: () => void = () => {};
    let dupCalls = 0;
    const dupFn = () => {
      dupCalls += 1;
      unsubA();
    };
    unsubA = emitter4.on(dupFn);
    const unsubB = emitter4.on(dupFn);

    emitter4.trigger(1);
    expect(dupCalls).toBe(2);
    expect(emitter4.subscribers).toHaveLength(1);
    unsubB();

    const emitter5 = new Emitter<[number]>();
    let unsubSecond: () => void = () => {};
    let skipSecondCalls = 0;
    const dupSkipFn = () => {
      skipSecondCalls += 1;
      unsubSecond();
    };
    emitter5.on(dupSkipFn);
    unsubSecond = emitter5.on(dupSkipFn);

    emitter5.trigger(1);
    expect(skipSecondCalls).toBe(1);
    expect(emitter5.subscribers).toHaveLength(1);
  });

  it("supports mid-trigger cancellation in once(h1, h2) via off/clear/detach and exposes actual handlers in subscribers", () => {
    // 1. h1 calls emitter.off(h2) -> h2 must NOT run
    const emitter1 = new Emitter<[number]>();
    const h2a = vi.fn();
    const h1a = vi.fn(() => {
      emitter1.off(h2a);
    });
    emitter1.once(h1a, h2a);
    expect(emitter1.subscribers).toEqual([h1a, h2a]);

    emitter1.trigger(1);
    expect(h1a).toHaveBeenCalledTimes(1);
    expect(h2a).not.toHaveBeenCalled();
    expect(emitter1.subscribers).toHaveLength(0);

    // 2. h1 calls emitter.clear() -> h2 must NOT run
    const emitter2 = new Emitter<[number]>();
    const h2b = vi.fn();
    const h1b = vi.fn(() => {
      emitter2.clear();
    });
    emitter2.once(h1b, h2b);
    expect(emitter2.subscribers).toEqual([h1b, h2b]);

    emitter2.trigger(1);
    expect(h1b).toHaveBeenCalledTimes(1);
    expect(h2b).not.toHaveBeenCalled();
    expect(emitter2.subscribers).toHaveLength(0);

    // 3. h1 calls returned detach() -> h2 must NOT run
    const emitter3 = new Emitter<[number]>();
    const h2c = vi.fn();
    let detach: () => void = () => {};
    const h1c = vi.fn(() => {
      detach();
    });
    detach = emitter3.once(h1c, h2c);
    expect(emitter3.subscribers).toEqual([h1c, h2c]);

    emitter3.trigger(1);
    expect(h1c).toHaveBeenCalledTimes(1);
    expect(h2c).not.toHaveBeenCalled();
    expect(emitter3.subscribers).toHaveLength(0);
  });

  it("cleans up all sibling handlers in once(h1, h2) when h1 throws", () => {
    const emitter = new Emitter<[number]>();
    const h2 = vi.fn();
    const h1 = vi.fn(() => {
      throw new Error("h1 failed");
    });

    emitter.once(h1, h2);
    expect(emitter.subscribers).toEqual([h1, h2]);

    expect(() => emitter.trigger(1)).toThrow("h1 failed");
    expect(h1).toHaveBeenCalledTimes(1);
    expect(h2).not.toHaveBeenCalled();
    expect(emitter.subscribers).toHaveLength(0);

    // Subsequent trigger invokes neither h1 nor h2
    expect(() => emitter.trigger(2)).not.toThrow();
    expect(h1).toHaveBeenCalledTimes(1);
    expect(h2).not.toHaveBeenCalled();
  });
});

describe("Wave 13 #121: PromisePool hardening", () => {
  type InternalPoolHandle = {
    pool: {
      removeEventListener: (type: "fulfilled", listener: unknown) => void;
      _listeners?: Record<string, unknown[]>;
    };
  };

  it("resolves in ascending numeric index order, ignores void entries, uses zero setTimeout, and cleans up fulfilled listener synchronously on settlement", async () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    try {
      const d0 = createDeferred<void | readonly [number, string]>();
      const d2 = createDeferred<void | readonly [number, string]>();
      const d10 = createDeferred<void | readonly [number, string]>();
      const dVoid = createDeferred<void | readonly [number, string]>();

      function* gen(): IterableIterator<
        Promise<void | readonly [number, string]>
      > {
        yield d10.promise;
        yield dVoid.promise;
        yield d0.promise;
        yield d2.promise;
      }

      const pool = new PromisePool<string>(gen(), 4);
      const internal = (pool as unknown as InternalPoolHandle).pool;
      const removeSpy = vi.spyOn(internal, "removeEventListener");

      const allPromise = pool.all();

      // Complete out of order: 2 -> void -> 10 -> 0
      d2.resolve([2, "two"]);
      dVoid.resolve(undefined);
      d10.resolve([10, "ten"]);
      d0.resolve([0, "zero"]);

      const result = await allPromise;

      expect(result).toEqual(["zero", "two", "ten"]);
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(removeSpy).toHaveBeenCalledTimes(1);
      expect(removeSpy).toHaveBeenCalledWith("fulfilled", expect.any(Function));
      expect(internal._listeners?.fulfilled ?? []).toHaveLength(0);
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });

  it("removes fulfilled listener on rejection without leaking timers or listeners", async () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    try {
      const d0 = createDeferred<void | readonly [number, string]>();
      const d1 = createDeferred<void | readonly [number, string]>();

      function* gen(): IterableIterator<
        Promise<void | readonly [number, string]>
      > {
        yield d0.promise;
        yield d1.promise;
      }

      const pool = new PromisePool<string>(gen(), 2);
      const internal = (pool as unknown as InternalPoolHandle).pool;
      const removeSpy = vi.spyOn(internal, "removeEventListener");

      const allPromise = pool.all();

      d0.resolve([0, "ok"]);
      d1.reject(new Error("pool item failed"));

      await expect(allPromise).rejects.toThrow("pool item failed");
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(removeSpy).toHaveBeenCalledTimes(1);
      expect(internal._listeners?.fulfilled ?? []).toHaveLength(0);
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });

  it("handles empty iterator cleanly with zero leaked listeners or timers", async () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    try {
      function* emptyGen(): IterableIterator<
        Promise<void | readonly [number, string]>
      > {}

      const pool = new PromisePool<string>(emptyGen(), 2);
      const internal = (pool as unknown as InternalPoolHandle).pool;
      const removeSpy = vi.spyOn(internal, "removeEventListener");

      await expect(pool.all()).resolves.toEqual([]);
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(removeSpy).toHaveBeenCalledTimes(1);
      expect(internal._listeners?.fulfilled ?? []).toHaveLength(0);
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });

  it("sorts negative numeric indices properly and cleans up fulfilled listener when iterator.next() throws synchronously", async () => {
    const setTimeoutSpy = vi.spyOn(globalThis, "setTimeout");
    try {
      // 1. Negative indices resolve in strict ascending numeric order: -2, -1, 0
      function* negGen(): IterableIterator<
        Promise<void | readonly [number, string]>
      > {
        yield Promise.resolve([0, "zero"] as const);
        yield Promise.resolve([-2, "neg2"] as const);
        yield Promise.resolve([-1, "neg1"] as const);
      }

      const negPool = new PromisePool<string>(negGen(), 3);
      const negInternal = (negPool as unknown as InternalPoolHandle).pool;
      const negRemoveSpy = vi.spyOn(negInternal, "removeEventListener");

      await expect(negPool.all()).resolves.toEqual(["neg2", "neg1", "zero"]);
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(negRemoveSpy).toHaveBeenCalledTimes(1);
      expect(negInternal._listeners?.fulfilled ?? []).toHaveLength(0);

      // 2. Iterator throwing synchronously from iterator.next() still removes fulfilled listener
      const throwingIterator: IterableIterator<
        Promise<void | readonly [number, string]>
      > = {
        [Symbol.iterator]() {
          return this;
        },
        next() {
          throw new Error("sync iterator boom");
        },
      };

      const throwPool = new PromisePool<string>(throwingIterator, 2);
      const throwInternal = (throwPool as unknown as InternalPoolHandle).pool;
      const throwRemoveSpy = vi.spyOn(throwInternal, "removeEventListener");

      await expect(throwPool.all()).rejects.toThrow("sync iterator boom");
      expect(setTimeoutSpy).not.toHaveBeenCalled();
      expect(throwRemoveSpy).toHaveBeenCalledTimes(1);
      expect(throwInternal._listeners?.fulfilled ?? []).toHaveLength(0);
    } finally {
      setTimeoutSpy.mockRestore();
    }
  });
});
