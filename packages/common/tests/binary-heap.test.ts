import { BinaryHeap } from "../src/binary-heap";

describe("BinaryHeap", () => {
  const numberHeap = () => new BinaryHeap<number>((n) => n);

  const drain = (heap: BinaryHeap<number>) => {
    const out: number[] = [];
    while (heap.size() > 0) {
      out.push(heap.pop()!);
    }
    return out;
  };

  describe("empty heap", () => {
    it("has size 0", () => {
      expect(numberHeap().size()).toBe(0);
    });

    it("pop() returns null", () => {
      expect(numberHeap().pop()).toBe(null);
    });

    it("remove() is a no-op and does not throw", () => {
      const heap = numberHeap();
      expect(() => heap.remove(1)).not.toThrow();
      expect(heap.size()).toBe(0);
    });
  });

  describe("push / pop", () => {
    it("tracks size as items are added and removed", () => {
      const heap = numberHeap();
      [3, 1, 2].forEach((n) => heap.push(n));
      expect(heap.size()).toBe(3);

      heap.pop();
      expect(heap.size()).toBe(2);
    });

    it("pops a single pushed element back out", () => {
      const heap = numberHeap();
      heap.push(42);
      expect(heap.pop()).toBe(42);
      expect(heap.pop()).toBe(null);
    });

    it("always pops the smallest score first", () => {
      const heap = numberHeap();
      [5, 3, 8, 1, 9, 2, 7].forEach((n) => heap.push(n));
      expect(drain(heap)).toEqual([1, 2, 3, 5, 7, 8, 9]);
    });

    it("handles duplicate scores", () => {
      const heap = numberHeap();
      [4, 1, 4, 1, 2].forEach((n) => heap.push(n));
      expect(drain(heap)).toEqual([1, 1, 2, 4, 4]);
    });

    it("maintains the heap invariant for a large adversarial (reverse-sorted) input", () => {
      const heap = numberHeap();
      // pushing in descending order forces a sift-up on every insert
      const input = Array.from({ length: 1000 }, (_, i) => 1000 - i);
      input.forEach((n) => heap.push(n));
      expect(drain(heap)).toEqual([...input].sort((a, b) => a - b));
    });
  });

  describe("remove", () => {
    it("removes an interior element and keeps the rest ordered", () => {
      const heap = numberHeap();
      [5, 3, 8, 1, 9].forEach((n) => heap.push(n));

      heap.remove(8);

      expect(heap.size()).toBe(4);
      expect(drain(heap)).toEqual([1, 3, 5, 9]);
    });

    it("can remove the current minimum", () => {
      const heap = numberHeap();
      [5, 3, 8, 1, 9].forEach((n) => heap.push(n));

      heap.remove(1);

      expect(heap.size()).toBe(4);
      expect(heap.pop()).toBe(3);
    });
  });

  describe("rescoreElement", () => {
    type Node = { id: string; f: number };

    it("re-sorts a node after its score is lowered", () => {
      const heap = new BinaryHeap<Node>((node) => node.f);

      const a = { id: "a", f: 10 };
      const b = { id: "b", f: 20 };
      const c = { id: "c", f: 30 };
      [a, b, c].forEach((node) => heap.push(node));

      c.f = 5;
      heap.rescoreElement(c);

      expect(heap.pop()).toBe(c);
      expect(heap.pop()).toBe(a);
      expect(heap.pop()).toBe(b);
    });
  });

  describe("Wave 14 #123: remove, rescoreElement, and bounds hardening", () => {
    type Node = { id: string; f: number };

    it("remove() is a no-op for an absent node on a non-empty heap across all score orderings without hanging or corrupting the heap", () => {
      const heap = numberHeap();
      [10, 20, 30].forEach((n) => heap.push(n));

      // absent > max, absent < min (previously infinite loop in bubbleUp(-1)),
      // min < absent < max, and absent with score === tail
      heap.remove(999);
      heap.remove(-5);
      heap.remove(15);

      const objHeap = new BinaryHeap<Node>((node) => node.f);
      const a = { id: "a", f: 10 };
      const b = { id: "b", f: 20 };
      const c = { id: "c", f: 30 };
      [a, b, c].forEach((n) => objHeap.push(n));
      objHeap.remove({ id: "absent-eq-end", f: 30 });

      expect(heap.size()).toBe(3);
      expect(drain(heap)).toEqual([10, 20, 30]);
      expect(objHeap.size()).toBe(3);
      expect([objHeap.pop(), objHeap.pop(), objHeap.pop()]).toEqual([a, b, c]);
    });

    it("remove() restores min-heap order even when the removed node's score was mutated beforehand and when removing the last element", () => {
      const heapMut = new BinaryHeap<Node>((node) => node.f);
      // Left subtree (idx 1) has large scores [50, 60, 70, 80, 90, 100, 110];
      // right subtree (idx 2) has small scores [2, 3, 4], ending with tail 10 at idx 11.
      const nodes = [1, 50, 2, 60, 70, 3, 4, 80, 90, 100, 110, 10].map(
        (f, idx) => ({ id: `m${idx}`, f }),
      );
      nodes.forEach((n) => heapMut.push(n));

      // Mutate node with f=60 (idx 3, parent f=50) down to 0, then remove it:
      // replacement `end` (f=10) has 10 > 0 so old code sifts DOWN instead of UP past 50!
      const target = nodes[3];
      target.f = 0;
      heapMut.remove(target);

      const out: number[] = [];
      while (heapMut.size() > 0) {
        out.push(heapMut.pop()!.f);
      }
      expect(out).toEqual([1, 2, 3, 4, 10, 50, 70, 80, 90, 100, 110]);

      // Removing the last element works cleanly too
      const heapLast = numberHeap();
      [1, 2, 3].forEach((n) => heapLast.push(n));
      heapLast.remove(3);
      expect(drain(heapLast)).toEqual([1, 2]);
    });

    it("rescoreElement() is a no-op for absent nodes and restores heap order when score increases, decreases, or stays unchanged", () => {
      const heap = new BinaryHeap<Node>((node) => node.f);
      const missing = { id: "missing", f: 5 };

      // Absent node on empty heap must NOT throw or corrupt content[-1]
      expect(() => heap.rescoreElement(missing)).not.toThrow();
      expect(heap.size()).toBe(0);

      const a = { id: "a", f: 10 };
      const b = { id: "b", f: 20 };
      const c = { id: "c", f: 30 };
      const d = { id: "d", f: 40 };
      const e = { id: "e", f: 50 };
      [a, b, c, d, e].forEach((node) => heap.push(node));

      // Absent node on non-empty heap must NOT throw or corrupt heap
      expect(() => heap.rescoreElement(missing)).not.toThrow();
      expect(heap.size()).toBe(5);

      // Increasing root's score MUST sift it down toward leaves
      // After this, heap is [b(20), d(40), c(30), a(45), e(50)]
      a.f = 45;
      heap.rescoreElement(a);

      // Increasing a non-root interior node (d at idx 1, children a(45) & e(50)) MUST sift it down
      d.f = 60;
      heap.rescoreElement(d);

      // Decreasing a leaf's score MUST sift it up toward root
      e.f = 5;
      heap.rescoreElement(e);

      // Unchanged score keeps heap valid
      heap.rescoreElement(c);

      const drained: string[] = [];
      while (heap.size() > 0) {
        drained.push(heap.pop()!.id);
      }
      expect(drained).toEqual(["e", "b", "c", "a", "d"]);
    });

    it("remove() and rescoreElement() preserve min-heap order with NaN elements", () => {
      let nanScore = 100;
      const heap = new BinaryHeap<number>((n) =>
        Number.isNaN(n) ? nanScore : n,
      );
      [1, 5, 2, Number.NaN].forEach((n) => heap.push(n));

      // Removing root puts tail NaN at idx 0: bubbleUp(0) MUST still run even though NaN !== NaN
      heap.remove(1);
      expect(heap.pop()).toBe(2);
      expect(heap.pop()).toBe(5);
      expect(Number.isNaN(heap.pop()!)).toBe(true);

      // rescoreElement(NaN) and remove(NaN) MUST locate NaN via SameValueZero
      nanScore = 100;
      const heap2 = new BinaryHeap<number>((n) =>
        Number.isNaN(n) ? nanScore : n,
      );
      [10, 20, Number.NaN].forEach((n) => heap2.push(n));
      nanScore = 1;
      heap2.rescoreElement(Number.NaN);
      expect(Number.isNaN(heap2.pop()!)).toBe(true);

      heap2.push(Number.NaN);
      heap2.remove(Number.NaN);
      expect(heap2.size()).toBe(2);
      expect(drain(heap2)).toEqual([10, 20]);
    });

    it("sinkDown() and bubbleUp() ignore out-of-range and non-integer indices", () => {
      const heap = numberHeap();
      [10, 20, 30].forEach((n) => heap.push(n));

      expect(() => heap.sinkDown(-1)).not.toThrow();
      expect(() => heap.sinkDown(999)).not.toThrow();
      expect(() => heap.sinkDown(1.5)).not.toThrow();
      expect(() => heap.sinkDown(Number.NaN)).not.toThrow();
      expect(() => heap.bubbleUp(-1)).not.toThrow();
      expect(() => heap.bubbleUp(999)).not.toThrow();
      expect(() => heap.bubbleUp(1.5)).not.toThrow();
      expect(() => heap.bubbleUp(Number.NaN)).not.toThrow();
      expect(heap.size()).toBe(3);
      expect(drain(heap)).toEqual([10, 20, 30]);
    });
  });
});
