import type { UnsubscribeCallback } from "@excalidraw/excalidraw/types";

type Subscriber<T extends unknown[]> = (...payload: T) => void;

type Registration<T extends unknown[]> = {
  fn: Subscriber<T>;
  active: boolean;
  once: boolean;
  onceGroup?: Set<Registration<T>>;
};

export class Emitter<T extends unknown[] = []> {
  public subscribers: Subscriber<T>[] = [];
  private registrations: Registration<T>[] = [];

  private removeRegistrations(predicate: (reg: Registration<T>) => boolean) {
    let writeIdx = 0;
    for (let i = 0; i < this.registrations.length; i++) {
      const reg = this.registrations[i];
      if (predicate(reg)) {
        reg.active = false;
      } else {
        this.registrations[writeIdx] = reg;
        this.subscribers[writeIdx] = reg.fn;
        writeIdx++;
      }
    }
    this.registrations.length = writeIdx;
    this.subscribers.length = writeIdx;
  }

  private addRegistrations(
    handlers: Subscriber<T>[] | Subscriber<T>[][],
    once: boolean,
  ): UnsubscribeCallback {
    const _handlers = handlers
      .flat()
      .filter((item): item is Subscriber<T> => typeof item === "function");

    if (_handlers.length === 0) {
      return () => {};
    }

    const entries: Registration<T>[] = _handlers.map((fn) => ({
      fn,
      active: true,
      once,
    }));

    if (once && entries.length > 1) {
      const onceGroup = new Set(entries);
      for (const entry of entries) {
        entry.onceGroup = onceGroup;
      }
    }

    this.registrations.push(...entries);
    this.subscribers.push(..._handlers);

    let active = true;
    return () => {
      if (!active) {
        return;
      }
      active = false;
      if (!entries.some((entry) => entry.active)) {
        return;
      }
      const entrySet = new Set(entries);
      this.removeRegistrations((reg) => entrySet.has(reg));
    };
  }

  private invokeRegistration(reg: Registration<T>, payload: T) {
    if (!reg.active) {
      return;
    }
    if (reg.once) {
      this.removeRegistrations((item) => item === reg);
    }
    if (reg.onceGroup) {
      const onceGroup = reg.onceGroup;
      try {
        reg.fn(...payload);
      } catch (error) {
        this.removeRegistrations((item) => onceGroup.has(item));
        throw error;
      }
      return;
    }
    reg.fn(...payload);
  }

  /**
   * Attaches subscriber
   *
   * @returns unsubscribe function
   */
  on(...handlers: Subscriber<T>[] | Subscriber<T>[][]): UnsubscribeCallback {
    return this.addRegistrations(handlers, false);
  }

  once(...handlers: Subscriber<T>[] | Subscriber<T>[][]): UnsubscribeCallback {
    return this.addRegistrations(handlers, true);
  }

  off(...handlers: Subscriber<T>[] | Subscriber<T>[][]) {
    const _handlers = handlers.flat();
    if (_handlers.length === 0) {
      return;
    }
    const handlerSet = new Set(_handlers);
    this.removeRegistrations((reg) => handlerSet.has(reg.fn));
  }

  trigger(...payload: T) {
    const len = this.registrations.length;
    if (len === 0) {
      return this;
    }
    if (len === 1) {
      this.invokeRegistration(this.registrations[0], payload);
      return this;
    }
    const snapshot = this.registrations.slice();
    for (let i = 0; i < snapshot.length; i++) {
      this.invokeRegistration(snapshot[i], payload);
    }
    return this;
  }

  clear() {
    for (const reg of this.registrations) {
      reg.active = false;
    }
    this.registrations = [];
    this.subscribers = [];
  }
}
