import { deepCopyElement } from "./duplicate";

import type { ExcalidrawElement, NonDeletedExcalidrawElement } from "./types";

/**
 * Copy-on-Write `Map` snapshot of non-deleted scene elements captured at
 * pointer-down time.
 *
 * Avoids eagerly deep-copying every element in the scene on `pointerdown`:
 * - Elements are only deep-copied lazily on first `.get(id)` / iteration read,
 *   or right before their first live in-place mutation via
 *   `snapshotBeforeMutation(element)`.
 * - Preserves full ES `Map` semantics (including `size`, `has`, `keys`,
 *   `delete` + re-`set` insertion order, and `===` reference stability across
 *   repeated `.get(id)` calls).
 */
export class LazyOriginalElementsMap extends Map<
  ExcalidrawElement["id"],
  NonDeletedExcalidrawElement
> {
  private readonly baseMap: ReadonlyMap<
    ExcalidrawElement["id"],
    NonDeletedExcalidrawElement
  >;
  private readonly overrides = new Map<
    ExcalidrawElement["id"],
    NonDeletedExcalidrawElement
  >();
  private readonly deleted = new Set<ExcalidrawElement["id"]>();
  private clearedBase = false;
  private baseOverrideCount = 0;

  constructor(
    baseMap: ReadonlyMap<ExcalidrawElement["id"], NonDeletedExcalidrawElement>,
  ) {
    super();
    this.baseMap = baseMap;
  }

  /**
   * Freezes a deep copy of `element` before its first live in-place mutation,
   * iff this map still points directly at that exact live base object.
   */
  public snapshotBeforeMutation(element: ExcalidrawElement): void {
    if (
      this.clearedBase ||
      this.deleted.has(element.id) ||
      this.overrides.has(element.id)
    ) {
      return;
    }
    const base = this.baseMap.get(element.id);
    if (base === element) {
      this.overrides.set(element.id, deepCopyElement(base));
      this.baseOverrideCount++;
    }
  }

  public override get size(): number {
    return (
      (this.clearedBase
        ? 0
        : this.baseMap.size - this.deleted.size - this.baseOverrideCount) +
      this.overrides.size
    );
  }

  public override has(key: ExcalidrawElement["id"]): boolean {
    if (this.overrides.has(key)) {
      return true;
    }
    if (this.clearedBase || this.deleted.has(key)) {
      return false;
    }
    return this.baseMap.has(key);
  }

  public override get(
    key: ExcalidrawElement["id"],
  ): NonDeletedExcalidrawElement | undefined {
    if (this.overrides.has(key)) {
      return this.overrides.get(key);
    }
    if (this.clearedBase || this.deleted.has(key)) {
      return undefined;
    }
    const base = this.baseMap.get(key);
    if (!base) {
      return undefined;
    }
    const copy = deepCopyElement(base);
    this.overrides.set(key, copy);
    this.baseOverrideCount++;
    return copy;
  }

  public override set(
    key: ExcalidrawElement["id"],
    value: NonDeletedExcalidrawElement,
  ): this {
    if (
      !this.overrides.has(key) &&
      !this.clearedBase &&
      this.baseMap.has(key) &&
      !this.deleted.has(key)
    ) {
      this.baseOverrideCount++;
    }
    this.overrides.set(key, value);
    return this;
  }

  public override delete(key: ExcalidrawElement["id"]): boolean {
    let existed = false;
    if (this.overrides.has(key)) {
      if (
        !this.clearedBase &&
        this.baseMap.has(key) &&
        !this.deleted.has(key)
      ) {
        this.baseOverrideCount--;
        this.deleted.add(key);
      }
      this.overrides.delete(key);
      existed = true;
    } else if (
      !this.clearedBase &&
      !this.deleted.has(key) &&
      this.baseMap.has(key)
    ) {
      this.deleted.add(key);
      existed = true;
    }
    return existed;
  }

  public override clear(): void {
    this.clearedBase = true;
    this.overrides.clear();
    this.deleted.clear();
    this.baseOverrideCount = 0;
  }

  public override *keys(): MapIterator<ExcalidrawElement["id"]> {
    if (!this.clearedBase) {
      for (const key of this.baseMap.keys()) {
        if (this.clearedBase) {
          break;
        }
        if (!this.deleted.has(key)) {
          yield key;
        }
      }
    }
    for (const key of this.overrides.keys()) {
      if (this.clearedBase || !this.baseMap.has(key) || this.deleted.has(key)) {
        yield key;
      }
    }
  }

  public override *entries(): MapIterator<
    [ExcalidrawElement["id"], NonDeletedExcalidrawElement]
  > {
    if (!this.clearedBase) {
      for (const key of this.baseMap.keys()) {
        if (this.clearedBase) {
          break;
        }
        if (!this.deleted.has(key)) {
          const value = this.get(key);
          if (value !== undefined) {
            yield [key, value];
          }
        }
      }
    }
    for (const [key, value] of this.overrides.entries()) {
      if (this.clearedBase || !this.baseMap.has(key) || this.deleted.has(key)) {
        yield [key, value];
      }
    }
  }

  public override *values(): MapIterator<NonDeletedExcalidrawElement> {
    for (const [, value] of this.entries()) {
      yield value;
    }
  }

  public override [Symbol.iterator](): MapIterator<
    [ExcalidrawElement["id"], NonDeletedExcalidrawElement]
  > {
    return this.entries();
  }

  public override forEach(
    callbackfn: (
      value: NonDeletedExcalidrawElement,
      key: ExcalidrawElement["id"],
      map: Map<ExcalidrawElement["id"], NonDeletedExcalidrawElement>,
    ) => void,
    thisArg?: unknown,
  ): void {
    for (const [key, value] of this.entries()) {
      callbackfn.call(thisArg, value, key, this);
    }
  }
}
