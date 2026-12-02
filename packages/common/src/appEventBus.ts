import type { UnsubscribeCallback } from "@excalidraw/excalidraw/types";

import { Emitter } from "./emitter";
import { isProdEnv } from "./utils";

export type AppEventPayloadMap = Record<string, unknown[]>;

export type AppEventBehavior = {
  cardinality: "once" | "many";
  replay: "none" | "last";
};

export type AppEventBehaviorMap<Events extends AppEventPayloadMap> = {
  [K in keyof Events]: AppEventBehavior;
};

type AwaitableAppEventKeys<
  Events extends AppEventPayloadMap,
  Behavior extends AppEventBehaviorMap<Events>,
> = {
  [K in keyof Events]: Behavior[K]["cardinality"] extends "once"
    ? Behavior[K]["replay"] extends "last"
      ? K
      : never
    : never;
}[keyof Events];

type AppEventPromiseValue<Args extends unknown[]> = Args extends [infer Only]
  ? Only
  : Args;

export class AppEventBus<
  Events extends AppEventPayloadMap,
  Behavior extends AppEventBehaviorMap<Events>,
> {
  private readonly emitters = new Map<keyof Events, Emitter<unknown[]>>();
  private readonly lastPayload = new Map<keyof Events, unknown[]>();
  private readonly emittedOnce = new Set<keyof Events>();
  private readonly eventSeq = new Map<keyof Events, number>();
  private clearGeneration = 0;

  constructor(private readonly behavior: Behavior) {}

  private getEmitter<K extends keyof Events>(name: K): Emitter<Events[K]> {
    let emitter = this.emitters.get(name);
    if (!emitter) {
      emitter = new Emitter<unknown[]>();
      this.emitters.set(name, emitter);
    }
    return emitter as unknown as Emitter<Events[K]>;
  }

  private toPromiseValue<Args extends unknown[]>(
    args: Args,
  ): AppEventPromiseValue<Args> {
    return (args.length === 1 ? args[0] : args) as AppEventPromiseValue<Args>;
  }

  public on<K extends keyof Events>(
    name: K,
    callback: (...args: Events[K]) => void,
  ): UnsubscribeCallback;
  public on<K extends AwaitableAppEventKeys<Events, Behavior>>(
    name: K,
  ): Promise<AppEventPromiseValue<Events[K]>>;
  public on<K extends keyof Events>(
    name: K,
    callback?: (...args: Events[K]) => void,
  ): UnsubscribeCallback | Promise<AppEventPromiseValue<Events[K]>> {
    const eventBehavior = this.behavior[name];
    const cachedPayload = this.lastPayload.get(name) as Events[K] | undefined;

    if (callback) {
      if (eventBehavior.replay === "last" && cachedPayload) {
        const generation = this.clearGeneration;
        const seq = this.eventSeq.get(name) ?? 0;
        let active = true;

        queueMicrotask(() => {
          if (
            !active ||
            this.clearGeneration !== generation ||
            (this.eventSeq.get(name) ?? 0) !== seq
          ) {
            return;
          }
          callback(...cachedPayload);
        });

        if (eventBehavior.cardinality === "once") {
          return () => {
            active = false;
          };
        }

        const unsubscribe = this.getEmitter(name).on(callback);
        return () => {
          active = false;
          unsubscribe();
        };
      }

      if (eventBehavior.cardinality === "once" && this.emittedOnce.has(name)) {
        return () => {};
      }

      return this.getEmitter(name).on(callback);
    }

    if (
      eventBehavior.cardinality !== "once" ||
      eventBehavior.replay !== "last"
    ) {
      throw new Error(`Event "${String(name)}" requires a callback`);
    }

    if (cachedPayload) {
      return Promise.resolve(this.toPromiseValue(cachedPayload));
    }

    return new Promise<AppEventPromiseValue<Events[K]>>((resolve) => {
      this.getEmitter(name).once((...args: Events[K]) => {
        resolve(this.toPromiseValue(args));
      });
    });
  }

  public emit<K extends keyof Events>(name: K, ...args: Events[K]) {
    const eventBehavior = this.behavior[name];

    if (eventBehavior.cardinality === "once") {
      if (this.emittedOnce.has(name)) {
        if (!isProdEnv()) {
          throw new Error(`Event "${String(name)}" can only be emitted once`);
        }
        return;
      }
      this.emittedOnce.add(name);
    }

    this.eventSeq.set(name, (this.eventSeq.get(name) ?? 0) + 1);

    if (eventBehavior.replay === "last") {
      this.lastPayload.set(name, args);
    }

    const emitter = this.emitters.get(name);
    if (!emitter) {
      return;
    }

    try {
      (emitter as unknown as Emitter<Events[K]>).trigger(...args);
    } finally {
      if (eventBehavior.cardinality === "once") {
        emitter.clear();
        if (this.emitters.get(name) === emitter) {
          this.emitters.delete(name);
        }
      }
    }
  }

  public clear() {
    this.clearGeneration += 1;
    this.lastPayload.clear();
    this.emittedOnce.clear();
    this.eventSeq.clear();

    for (const emitter of this.emitters.values()) {
      emitter.clear();
    }

    this.emitters.clear();
  }
}
