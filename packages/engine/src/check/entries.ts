/** What makes the states a chapter is entered in as many as they are. */
import { carriedIn } from '../chapters';
import { quantityOf } from '../lookup';
import type { Chapter } from '../schema';
import type { GameState } from '../state';

/** Something the chapter carries, or what earlier games have found (`memory`, with no name). */
export interface Thing {
  /** `section` is the visit to a section. */
  kind: 'stat' | 'item' | 'keyword' | 'section' | 'calendar' | 'memory';
  name: string;
}

export interface Multiplier {
  /** One thing, or several that change together: each alone would seem to matter less. */
  things: Thing[];
  /**
   * The entries are this many times those that would be left if these were always the same: near 1
   * for what the rest already tells.
   */
  times: number;
}

type Part = Thing & { of(state: GameState): unknown };

/** Up to so many entries, pairs of things are compared by counting; above, by an estimate. */
const COUNTED = 10_000;

/** What two groups do together is at least so many times what they do apart: they are one. */
const TOGETHER = 2;

/** What is worth less than this seems to do nothing. */
const SOMETHING = 1.05;

/** An estimate may be so much short of the count, which has the last word. */
const SHORT = 0.95;

/**
 * Whole numbers below 2^44 that look like chance, always the same: hundreds can be summed exactly.
 */
function scattered(): () => number {
  let state = 0;
  const next = () => {
    state = (state + 0x9e3779b9) | 0;
    let mixed = Math.imul(state ^ (state >>> 16), 0x21f0aaad);
    mixed = Math.imul(mixed ^ (mixed >>> 15), 0x735a2d97);
    return (mixed ^ (mixed >>> 15)) >>> 0;
  };
  return () => (next() % 0x1000) * 0x100000000 + next();
}

/**
 * For each entry which of the different values it has, numbered as they come: things that always
 * tell each other have the same numbers.
 */
function numbered(values: readonly unknown[]): { which: Uint32Array; count: number } {
  const known = new Map<unknown, number>();
  const which = Uint32Array.from(values, (value) => {
    const key = typeof value === 'object' ? JSON.stringify(value) : value;
    const at = known.get(key) ?? known.size;
    known.set(key, at);
    return at;
  });
  return { which, count: known.size };
}

/** Parts of a chapter, by their place among all, that always tell each other. */
interface Varying {
  parts: number[];
  which: Uint32Array;
  /** For each entry a number standing for its value. */
  values: Float64Array;
}

const total = (varying: readonly Varying[], size: number) => {
  const sums = new Float64Array(size);
  for (const { values } of varying) {
    for (let i = 0; i < size; i += 1) {
      sums[i] = (sums[i] as number) + (values[i] as number);
    }
  }
  return sums;
};

/** How many different numbers there are, which are put in order: quicker than a set of them. */
function different(numbers: Float64Array): number {
  numbers.sort();
  let found = 0;
  for (let i = 0; i < numbers.length; i += 1) {
    found += i === 0 || numbers[i] !== numbers[i - 1] ? 1 : 0;
  }
  return found;
}

/**
 * About how many different numbers there are in `whole` less `one` less `other`, from their last
 * bits. Each marks a place, always the same: how many places are left without a mark tells it. It
 * takes no more than a look at each entry.
 */
export function estimated(
  whole: Int32Array,
  one: Int32Array,
  other: Int32Array,
  marks: Uint8Array,
) {
  const places = marks.length;
  marks.fill(0);
  let marked = 0;
  for (let i = 0; i < whole.length; i += 1) {
    const rest = (whole[i] as number) - (one[i] as number) - (other[i] as number);
    const place = rest & (places - 1);
    marked += 1 - (marks[place] as number);
    marks[place] = 1;
  }
  return -places * Math.log(1 - marked / places);
}

/**
 * The parts of a chapter that multiply its entries, the most first; every one that is not the same
 * in all of them is there. A state is compared as it is once the reader has entered, without what
 * follows from the rest (a threshold that is due).
 */
export function multipliers({ carries }: Chapter, entries: readonly GameState[]): Multiplier[] {
  const parts: Part[] = [
    ...[...carriedIn(carries.stats).keys()].map((name): Part => ({
      kind: 'stat',
      name,
      of: ({ stats }) => stats[name],
    })),
    ...[...carriedIn(carries.items).keys()].map((name): Part => ({
      kind: 'item',
      name,
      of: ({ inventory }) => quantityOf(inventory, name),
    })),
    ...carries.keywords.map((name): Part => ({
      kind: 'keyword',
      name,
      of: ({ keywords }) => keywords.includes(name),
    })),
    ...carries.visited.map((name): Part => ({
      kind: 'section',
      name,
      of: ({ visited }) => visited.includes(name),
    })),
    ...(carries.calendar
      ? [{ kind: 'calendar' as const, name: '', of: ({ calendar }: GameState) => calendar }]
      : []),
    { kind: 'memory', name: '', of: ({ memory, arrival }) => [memory, arrival] },
  ];

  // What always changes with something else seems to do nothing, since the other still tells it:
  // things that tell each other are one from the start, however many they are.
  const number = scattered();
  const varying: Varying[] = [];
  parts.forEach(({ of }, part) => {
    const { which, count } = numbered(entries.map(of));
    const same = varying.find((other) => which.every((value, i) => value === other.which[i]));
    if (same) {
      same.parts.push(part);
    } else if (count > 1) {
      const numbers = Float64Array.from({ length: count }, number);
      const values = Float64Array.from(which, (value) => numbers[value] as number);
      varying.push({ parts: [part], which, values });
    }
  });

  // An entry is the sum of the numbers of its parts: leaving some out is a subtraction.
  const size = entries.length;
  const whole = total(varying, size);
  const count = (left: Float64Array) => different(whole.map((sum, i) => sum - (left[i] as number)));
  const all = different(whole.slice());
  const groupOf = (of: Varying[]) => {
    const sums = total(of, size);
    return { of, times: all / count(sums), last: Int32Array.from(sums, (sum) => sum | 0) };
  };
  type Group = ReturnType<typeof groupOf>;
  let groups = varying.map((one) => groupOf([one]));

  // Then those that change together for the most part, two groups at a time, first those that do
  // the most together that they do not do apart.
  const last = Int32Array.from(whole, (sum) => sum | 0);
  const marks = new Uint8Array(2 ** Math.ceil(Math.log2(size + 1) + 1));
  const pairOf = (one: Group, other: Group) => {
    const both = [...one.of, ...other.of];
    const left =
      size > COUNTED ? estimated(last, one.last, other.last, marks) : count(total(both, size));
    return { one, other, both, gain: all / left / (one.times * other.times) };
  };
  let pairs = groups.flatMap((one, i) => groups.slice(i + 1).map((other) => pairOf(one, other)));
  for (;;) {
    const best = pairs.reduce<(typeof pairs)[number] | null>(
      (most, pair) => (pair.gain > (most?.gain ?? 0) ? pair : most),
      null,
    );
    if (!best || best.gain < TOGETHER * SHORT) {
      break;
    }
    const { one, other } = best;
    const both = groupOf(best.both);
    if (both.times < TOGETHER * one.times * other.times * (1 - 1e-9)) {
      pairs = pairs.filter((pair) => pair !== best);
      continue;
    }
    const rest = groups.filter((group) => group !== one && group !== other);
    pairs = [
      ...pairs.filter((pair) => ![pair.one, pair.other].some((it) => it === one || it === other)),
      ...rest.map((group) => pairOf(both, group)),
    ];
    groups = [...rest, both];
  }

  // Where any two things are told by the others, no two of them seem to do anything. As long as those
  // that seem so do twice what has been said of them, or more, larger groups of them are tried, the
  // most promising first; one is kept when it does twice what its own parts do.
  const product = (of: readonly Group[]) => of.reduce((sum, { times }) => sum * times, 1);
  const strong = groups.filter(({ times }) => times >= SOMETHING);
  const weak = groups.filter(({ times }) => times < SOMETHING);
  const missing = groupOf(weak.flatMap(({ of }) => of)).times / TOGETHER;
  let tried = weak.map((group) => ({ group, kept: [group] }));
  const kept = () => tried.flatMap((one) => one.kept);
  if (missing >= product(weak)) {
    pairs = weak.flatMap((one, i) => weak.slice(i + 1).map((other) => pairOf(one, other)));
  }
  while (tried.length > 1 && missing >= product(kept())) {
    const { one, other, both } = pairs.reduce((most, pair) =>
      pair.gain > most.gain ? pair : most,
    );
    const group = groupOf(both);
    const isIn = (it: Group) => it === one || it === other;
    const apart = tried.filter((it) => isIn(it.group)).flatMap((it) => it.kept);
    tried = tried.filter((it) => !isIn(it.group));
    pairs = [
      ...pairs.filter((pair) => !isIn(pair.one) && !isIn(pair.other)),
      ...tried.map((it) => pairOf(group, it.group)),
    ];
    tried.push({ group, kept: group.times >= TOGETHER * product(apart) ? [group] : apart });
  }

  return [...strong, ...kept()]
    .map(({ of, times }) => ({
      named: of.flatMap((one) => one.parts).sort((a, b) => a - b),
      times,
    }))
    .sort((one, other) => (one.named[0] as number) - (other.named[0] as number))
    .map(({ named, times }) => ({
      things: named.map((part) => {
        const { kind, name } = parts[part] as Part;
        return { kind, name };
      }),
      times,
    }))
    .sort((one, other) => other.times - one.times);
}
