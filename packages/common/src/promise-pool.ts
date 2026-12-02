import Pool from "es6-promise-pool";

// extending the missing types
// relying on the [Index, T] to keep a correct order
type TPromisePool<T, Index = number> = Pool<[Index, T][]> & {
  addEventListener: (
    type: "fulfilled",
    listener: (event: { data: { result: void | readonly [Index, T] } }) => void,
  ) => void;
  removeEventListener: (
    type: "fulfilled",
    listener: (event: { data: { result: void | readonly [Index, T] } }) => void,
  ) => void;
};

export class PromisePool<T> {
  private readonly pool: TPromisePool<T>;

  constructor(
    source: IterableIterator<Promise<void | readonly [number, T]>>,
    concurrency: number,
  ) {
    this.pool = new Pool(
      source as unknown as () => void | PromiseLike<[number, T][]>,
      concurrency,
    ) as TPromisePool<T>;
  }

  public async all(): Promise<T[]> {
    const entries = new Map<number, T>();
    const listener = (event: {
      data: { result: void | readonly [number, T] };
    }) => {
      if (event.data.result) {
        // by default pool does not return the results, so we are gathering them manually
        // with the correct call order (represented by the index in the tuple)
        const [index, value] = event.data.result;
        entries.set(index, value);
      }
    };

    this.pool.addEventListener("fulfilled", listener);

    try {
      await this.pool.start();
      return Array.from(entries.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, value]) => value);
    } finally {
      this.pool.removeEventListener("fulfilled", listener);
    }
  }
}
