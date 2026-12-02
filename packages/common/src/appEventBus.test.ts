import { vi } from "vitest";

import { AppEventBus } from "./appEventBus";
import { ENV } from "./constants";
import { Emitter } from "./emitter";
import { isProdEnv } from "./utils";

type TestEvents = {
  initialize: [api: number];
  bootOnceNoReplay: [tag: string];
  pointerUp: [pointerId: string];
  viewState: [zoom: number];
};

const behavior = {
  initialize: { cardinality: "once", replay: "last" },
  bootOnceNoReplay: { cardinality: "once", replay: "none" },
  pointerUp: { cardinality: "many", replay: "none" },
  viewState: { cardinality: "many", replay: "last" },
} as const;

const flushMicrotasks = async () => Promise.resolve();

describe("AppEventBus", () => {
  it("replays once events to late callback and Promise subscribers", async () => {
    const bus = new AppEventBus<TestEvents, typeof behavior>(behavior);
    bus.emit("initialize", 42);

    const calls: number[] = [];
    bus.on("initialize", (value) => {
      calls.push(value);
    });

    expect(calls).toEqual([]);
    await flushMicrotasks();
    expect(calls).toEqual([42]);

    await expect(bus.on("initialize")).resolves.toBe(42);
  });

  it("does not replay stream events to late subscribers", async () => {
    const bus = new AppEventBus<TestEvents, typeof behavior>(behavior);
    bus.emit("pointerUp", "first");

    const calls: string[] = [];
    bus.on("pointerUp", (pointerId) => {
      calls.push(pointerId);
    });

    await flushMicrotasks();
    expect(calls).toEqual([]);

    bus.emit("pointerUp", "second");
    expect(calls).toEqual(["second"]);
  });

  it("replays replay-last stream events and stays subscribed", async () => {
    const bus = new AppEventBus<TestEvents, typeof behavior>(behavior);
    bus.emit("viewState", 1);

    const calls: number[] = [];
    bus.on("viewState", (zoom) => {
      calls.push(zoom);
    });

    await flushMicrotasks();
    expect(calls).toEqual([1]);

    bus.emit("viewState", 2);
    expect(calls).toEqual([1, 2]);
  });

  it("throws when emitting a once event twice", () => {
    const bus = new AppEventBus<TestEvents, typeof behavior>(behavior);
    bus.emit("initialize", 1);

    expect(() => {
      bus.emit("initialize", 2);
    }).toThrow('Event "initialize" can only be emitted once');
  });

  it("cancels queued replay microtasks on synchronous unsubscribe for once+last and many+last (#126)", async () => {
    const bus = new AppEventBus<TestEvents, typeof behavior>(behavior);
    bus.emit("initialize", 42);
    bus.emit("viewState", 1);

    const onceCalls: number[] = [];
    const unsubOnce = bus.on("initialize", (value) => {
      onceCalls.push(value);
    });
    unsubOnce();

    const manyCalls: number[] = [];
    const unsubMany = bus.on("viewState", (zoom) => {
      manyCalls.push(zoom);
    });
    unsubMany();

    await flushMicrotasks();

    expect(onceCalls).toEqual([]);
    expect(manyCalls).toEqual([]);

    bus.emit("viewState", 2);
    expect(manyCalls).toEqual([]);
  });

  it("cancels queued replay microtasks when bus.clear() is called, even if re-emitted (#126)", async () => {
    const bus = new AppEventBus<TestEvents, typeof behavior>(behavior);
    bus.emit("initialize", 10);
    bus.emit("viewState", 100);

    const onceCalls: number[] = [];
    const manyCalls: number[] = [];
    bus.on("initialize", (value) => {
      onceCalls.push(value);
    });
    bus.on("viewState", (zoom) => {
      manyCalls.push(zoom);
    });

    bus.clear();
    // Re-emitting after clear() must NOT accidentally match the cleared generation's seq
    bus.emit("initialize", 20);
    bus.emit("viewState", 200);

    await flushMicrotasks();

    expect(onceCalls).toEqual([]);
    expect(manyCalls).toEqual([]);
  });

  it("suppresses stale replay microtask when a newer emit happens synchronously (#126)", async () => {
    const bus = new AppEventBus<TestEvents, typeof behavior>(behavior);
    bus.emit("viewState", 1);

    const calls: number[] = [];
    bus.on("viewState", (zoom) => {
      calls.push(zoom);
    });

    // Synchronously emit a newer payload before the queued replay microtask runs
    bus.emit("viewState", 2);
    await flushMicrotasks();

    expect(calls).toEqual([2]);
  });

  it("ignores duplicate once emits in production without overwriting lastPayload or re-notifying (#126)", async () => {
    vi.stubEnv("MODE", ENV.PRODUCTION);
    try {
      expect(isProdEnv()).toBe(true);

      const bus = new AppEventBus<TestEvents, typeof behavior>(behavior);
      const initialCalls: number[] = [];
      bus.on("initialize", (value) => {
        initialCalls.push(value);
      });

      bus.emit("initialize", 1);

      const betweenEmitsCalls: number[] = [];
      bus.on("initialize", (value) => {
        betweenEmitsCalls.push(value);
      });

      // Duplicate emit in production must silently no-op
      expect(() => {
        bus.emit("initialize", 2);
      }).not.toThrow();

      const afterSecondEmitCalls: number[] = [];
      bus.on("initialize", (value) => {
        afterSecondEmitCalls.push(value);
      });

      await flushMicrotasks();

      expect(initialCalls).toEqual([1]);
      expect(betweenEmitsCalls).toEqual([1]);
      expect(afterSecondEmitCalls).toEqual([1]);
      await expect(bus.on("initialize")).resolves.toBe(1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("does not leak dead subscribers when subscribing to an already-emitted once+none event (#126)", () => {
    const bus = new AppEventBus<TestEvents, typeof behavior>(behavior);
    const earlyCalls: string[] = [];
    bus.on("bootOnceNoReplay", (tag) => {
      earlyCalls.push(tag);
    });

    bus.emit("bootOnceNoReplay", "booted");
    expect(earlyCalls).toEqual(["booted"]);

    const emitterOnSpy = vi.spyOn(Emitter.prototype, "on");
    try {
      const lateCalls: string[] = [];
      const unsub = bus.on("bootOnceNoReplay", (tag) => {
        lateCalls.push(tag);
      });

      expect(emitterOnSpy).not.toHaveBeenCalled();
      expect(() => unsub()).not.toThrow();
      expect(lateCalls).toEqual([]);
    } finally {
      emitterOnSpy.mockRestore();
    }
  });
});
