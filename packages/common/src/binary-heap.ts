export class BinaryHeap<T> {
  private content: T[] = [];

  constructor(private scoreFunction: (node: T) => number) {}

  private findIndex(node: T): number {
    const idx = this.content.indexOf(node);
    if (idx !== -1 || !Number.isNaN(node)) {
      return idx;
    }
    return this.content.findIndex(Number.isNaN);
  }

  private siftUp(idx: number): boolean {
    if (!Number.isInteger(idx) || idx < 0 || idx >= this.content.length) {
      return false;
    }

    const startIdx = idx;
    const node = this.content[idx];
    const nodeScore = this.scoreFunction(node);
    while (idx > 0) {
      const parentN = Math.floor((idx - 1) / 2);
      const parent = this.content[parentN];
      if (nodeScore < this.scoreFunction(parent)) {
        this.content[idx] = parent;
        idx = parentN;
      } else {
        break;
      }
    }
    this.content[idx] = node;
    return idx !== startIdx;
  }

  sinkDown(idx: number) {
    this.siftUp(idx);
  }

  bubbleUp(idx: number) {
    const length = this.content.length;
    if (!Number.isInteger(idx) || idx < 0 || idx >= length) {
      return;
    }

    const node = this.content[idx];
    const score = this.scoreFunction(node);

    while (true) {
      const child1N = idx * 2 + 1;
      const child2N = child1N + 1;
      let smallestIdx = idx;
      let smallestScore = score;

      // Check left child
      if (child1N < length) {
        const child1Score = this.scoreFunction(this.content[child1N]);
        if (child1Score < smallestScore) {
          smallestIdx = child1N;
          smallestScore = child1Score;
        }
      }

      // Check right child
      if (child2N < length) {
        const child2Score = this.scoreFunction(this.content[child2N]);
        if (child2Score < smallestScore) {
          smallestIdx = child2N;
        }
      }

      if (smallestIdx === idx) {
        break;
      }

      // Move the smaller child up, continue finding position for node
      this.content[idx] = this.content[smallestIdx];
      idx = smallestIdx;
    }

    // Place node in its final position
    this.content[idx] = node;
  }

  push(node: T) {
    this.content.push(node);
    this.sinkDown(this.content.length - 1);
  }

  pop(): T | null {
    if (this.content.length === 0) {
      return null;
    }

    const result = this.content[0];
    const end = this.content.pop()!;

    if (this.content.length > 0) {
      this.content[0] = end;
      this.bubbleUp(0);
    }

    return result;
  }

  remove(node: T) {
    const i = this.findIndex(node);
    if (i === -1) {
      return;
    }

    const end = this.content.pop()!;

    if (i < this.content.length) {
      this.content[i] = end;
      if (!this.siftUp(i)) {
        this.bubbleUp(i);
      }
    }
  }

  size(): number {
    return this.content.length;
  }

  rescoreElement(node: T) {
    const idx = this.findIndex(node);
    if (idx === -1) {
      return;
    }

    if (!this.siftUp(idx)) {
      this.bubbleUp(idx);
    }
  }
}
