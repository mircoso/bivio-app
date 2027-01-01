/** Sets of small numbers, one bit for each: many of them, of the same size, for the exploration. */

/** About how many numbers of 32 bits are taken from the memory at a time, as a power of two. */
const CHUNK_BITS = 16;
const CHUNK = 2 ** CHUNK_BITS;

/** Sets kept by their place, which is given in order from 0. */
export class Sets {
  private readonly words: number;
  /** How many sets of a chunk, as a power of two. */
  private readonly shift: number;
  private readonly chunks: Uint32Array[] = [];

  constructor(words: number) {
    this.words = words;
    this.shift = Math.max(0, Math.floor(Math.log2(CHUNK / words)));
  }

  /** The chunk that holds a set, which is made when it is not there yet. */
  chunk(id: number): Uint32Array {
    const at = id >>> this.shift;
    while (this.chunks.length <= at) {
      this.chunks.push(new Uint32Array(this.words << this.shift));
    }
    return this.chunks[at] as Uint32Array;
  }

  /** Where a set begins in its chunk. */
  offset(id: number): number {
    return (id & ((1 << this.shift) - 1)) * this.words;
  }

  /** A view of a set: what is written there is written in the set. */
  view(id: number): Uint32Array {
    const from = this.offset(id);
    return this.chunk(id).subarray(from, from + this.words);
  }
}

/** Numbers of 32 bits, in a row that grows a chunk at a time: there may be a hundred million. */
export class Row {
  length = 0;
  private readonly chunks: Int32Array[] = [];

  push(value: number): number {
    const { length } = this;
    if (length % CHUNK === 0) {
      this.chunks.push(new Int32Array(CHUNK));
    }
    this.length += 1;
    this.set(length, value);
    return length;
  }

  at(index: number): number {
    return (this.chunks[index >>> CHUNK_BITS] as Int32Array)[index & (CHUNK - 1)] as number;
  }

  set(index: number, value: number): void {
    (this.chunks[index >>> CHUNK_BITS] as Int32Array)[index & (CHUNK - 1)] = value;
  }
}

export const has = (set: Uint32Array, bit: number): boolean =>
  ((set[bit >>> 5] as number) & (1 << (bit & 31))) !== 0;

export function put(set: Uint32Array, bit: number): void {
  set[bit >>> 5] = (set[bit >>> 5] as number) | (1 << (bit & 31));
}

export const isEmpty = (set: Uint32Array): boolean => set.every((word) => word === 0);

/** The least number of a set, or -1 when it is empty. */
export function least(set: Uint32Array): number {
  const at = set.findIndex((word) => word !== 0);
  const word = set[at] ?? 0;
  return at < 0 ? -1 : at * 32 + 31 - Math.clz32(word & -word);
}

export function size(set: Uint32Array): number {
  let found = 0;
  for (let word of set) {
    word -= (word >>> 1) & 0x55555555;
    word = (word & 0x33333333) + ((word >>> 2) & 0x33333333);
    found += Math.imul((word + (word >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
  }
  return found;
}

export function each(set: Uint32Array, visit: (bit: number) => void): void {
  for (let i = 0; i < set.length; i += 1) {
    for (let word = set[i] as number; word !== 0; word &= word - 1) {
      visit(i * 32 + 31 - Math.clz32(word & -word));
    }
  }
}

/** Adds to a set where each number of another goes, by a table, or the numbers as they are. */
export function send(from: Uint32Array, table: Uint16Array | null, into: Uint32Array): void {
  for (let i = 0; i < from.length; i += 1) {
    let word = from[i] as number;
    if (table === null) {
      into[i] = (into[i] as number) | word;
      continue;
    }
    while (word !== 0) {
      const to = table[i * 32 + 31 - Math.clz32(word & -word)] as number;
      into[to >>> 5] = (into[to >>> 5] as number) | (1 << (to & 31));
      word &= word - 1;
    }
  }
}

/** Those of a set that a table takes to one of the numbers of another. */
export function sentTo(from: Uint32Array, table: Uint16Array | null, goal: Uint32Array) {
  const found = new Uint32Array(from.length);
  each(from, (bit) => {
    if (has(goal, table === null ? bit : (table[bit] as number))) {
      put(found, bit);
    }
  });
  return found;
}
