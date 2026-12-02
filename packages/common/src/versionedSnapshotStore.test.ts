import { VersionedSnapshotStore } from "./versionedSnapshotStore";

import type { VersionedSnapshot } from "./versionedSnapshotStore";

describe("VersionedSnapshotStore", () => {
  it("resolves waiting pull() promises even when a subscriber throws inside set() (#126)", async () => {
    const store = new VersionedSnapshotStore("v0");
    const waiter1 = store.pull(0);
    const waiter2 = store.pull(0);

    store.subscribe(() => {
      throw new Error("subscriber exploded");
    });

    expect(() => {
      store.set("v1");
    }).toThrow("subscriber exploded");

    await expect(waiter1).resolves.toEqual({ version: 1, value: "v1" });
    await expect(waiter2).resolves.toEqual({ version: 1, value: "v1" });
    expect(store.getSnapshot()).toEqual({ version: 1, value: "v1" });
  });

  it("does not clobber or mis-resolve a pull(snapshot.version) registered inside a subscriber (#126)", async () => {
    const store = new VersionedSnapshotStore("v0");
    const initialWaiter = store.pull(0);

    let nextWaiter: Promise<VersionedSnapshot<string>> | null = null;
    let nextWaiterResolved = false;

    store.subscribe((snapshot) => {
      if (snapshot.version === 1) {
        nextWaiter = store.pull(snapshot.version);
        nextWaiter.then(() => {
          nextWaiterResolved = true;
        });
      }
    });

    expect(store.set("v1")).toBe(true);
    await expect(initialWaiter).resolves.toEqual({ version: 1, value: "v1" });

    // Flush microtasks: nextWaiter must still be pending waiting for version 2
    await Promise.resolve();
    await Promise.resolve();
    expect(nextWaiter).not.toBeNull();
    expect(nextWaiterResolved).toBe(false);

    expect(store.set("v2")).toBe(true);
    await expect(nextWaiter!).resolves.toEqual({ version: 2, value: "v2" });
    expect(nextWaiterResolved).toBe(true);
  });

  it("snapshots subscribers so mid-set subscribe() does not fire in-flight and mid-set unsubscribe skips removed listeners (#126)", () => {
    const store = new VersionedSnapshotStore(0);
    const calls: string[] = [];

    let unsubSecond: () => void = () => {};

    store.subscribe((snapshot) => {
      calls.push(`first:${snapshot.value}`);
      if (snapshot.value === 1) {
        unsubSecond();
        store.subscribe((lateSnapshot) => {
          calls.push(`late:${lateSnapshot.value}`);
        });
      }
    });

    unsubSecond = store.subscribe((snapshot) => {
      calls.push(`second:${snapshot.value}`);
    });

    store.set(1);
    expect(calls).toEqual(["first:1"]);

    store.set(2);
    expect(calls).toEqual(["first:1", "first:2", "late:2"]);
  });

  it("supports update(), custom isEqual, and immediate pull() when version differs", async () => {
    const store = new VersionedSnapshotStore(
      { count: 1, label: "a" },
      (prev, next) => prev.count === next.count,
    );

    const seen: VersionedSnapshot<{ count: number; label: string }>[] = [];
    store.subscribe((snapshot) => {
      seen.push(snapshot);
    });

    // Immediate pull with default sinceVersion (-1)
    await expect(store.pull()).resolves.toEqual({
      version: 0,
      value: { count: 1, label: "a" },
    });

    // Equal according to custom isEqual -> no-op
    expect(store.set({ count: 1, label: "b" })).toBe(false);
    expect(store.getSnapshot()).toEqual({
      version: 0,
      value: { count: 1, label: "a" },
    });
    expect(seen).toEqual([]);

    // update() changes count -> increments version and notifies
    const pending = store.pull(0);
    expect(
      store.update((prev) => ({ count: prev.count + 1, label: "updated" })),
    ).toBe(true);

    const expected = { version: 1, value: { count: 2, label: "updated" } };
    expect(store.getSnapshot()).toEqual(expected);
    expect(seen).toEqual([expected]);
    await expect(pending).resolves.toEqual(expected);
    await expect(store.pull(0)).resolves.toEqual(expected);
  });
});
