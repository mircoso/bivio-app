/**
 * Which ways of a map have been gone, or can be told apart, from the ways between sections. Ways
 * are known one by one, not in the order they were gone in: through pages that belong to no place,
 * a way is claimed only when there is no doubt which it was.
 */

/** The way out a threshold takes the reader by: it is not a way walked. */
export const REDIRECT = '@redirect';

/** The place each section belongs to, when it belongs to one. */
export type PlaceOf = ReadonlyMap<string, string>;

export interface Stretch {
  /** Sections of no place, joined to one another. */
  sections: string[];
  /** The places it is entered from, and those it leads to. */
  from: Set<string>;
  to: Set<string>;
  /** Some way into it is a redirect: what leaves it may not have come from a place. */
  jumpedInto: boolean;
}

type Way = readonly [from: string, exit: string, to: string];

export function stretchesOf(ways: readonly Way[], placeOf: PlaceOf): Stretch[] {
  const joined = new Map<string, string>();
  const rootOf = (section: string): string => {
    const above = joined.get(section);
    if (above === undefined || above === section) {
      joined.set(section, section);
      return section;
    }
    const root = rootOf(above);
    joined.set(section, root);
    return root;
  };
  for (const [from, exit, to] of ways) {
    for (const section of [from, to]) {
      if (!placeOf.has(section)) {
        rootOf(section);
      }
    }
    if (exit !== REDIRECT && !placeOf.has(from) && !placeOf.has(to)) {
      joined.set(rootOf(from), rootOf(to));
    }
  }

  const stretches = new Map<string, Stretch>();
  const stretchOf = (section: string) => {
    const root = rootOf(section);
    let stretch = stretches.get(root);
    if (!stretch) {
      stretch = { sections: [], from: new Set(), to: new Set(), jumpedInto: false };
      stretches.set(root, stretch);
    }
    return stretch;
  };
  for (const section of [...joined.keys()]) {
    stretchOf(section).sections.push(section);
  }
  for (const [from, exit, to] of ways) {
    const [left, reached] = [placeOf.get(from), placeOf.get(to)];
    if (reached === undefined && exit === REDIRECT) {
      stretchOf(to).jumpedInto = true;
    } else if (reached === undefined && left !== undefined) {
      stretchOf(to).from.add(left);
    } else if (reached !== undefined && left === undefined && exit !== REDIRECT) {
      stretchOf(from).to.add(reached);
    }
  }
  return [...stretches.values()];
}

/**
 * The pairs of places a way is known to have been gone between. `start` is the section a game
 * begins on: when it belongs to no place, one is there without having come from anywhere.
 * `current` is where the reader is: a page of no place entered from more than one has, then, not
 * yet led anywhere from the latest of them.
 */
export function passagesBetween(
  passages: readonly Way[],
  placeOf: PlaceOf,
  start?: string,
  current?: string,
): [string, string][] {
  const pairs = passages.flatMap(([from, exit, to]): [string, string][] => {
    const [left, reached] = [placeOf.get(from), placeOf.get(to)];
    return exit !== REDIRECT && left !== undefined && reached !== undefined && left !== reached
      ? [[left, reached]]
      : [];
  });
  for (const { sections, from, to, jumpedInto } of stretchesOf(passages, placeOf)) {
    const touching = [...new Set([...from, ...to])];
    const [first] = from;
    const begunIn = start !== undefined && sections.includes(start);
    const unfinished = current !== undefined && from.size > 1 && sections.includes(current);
    if (jumpedInto || begunIn || unfinished || first === undefined) {
      continue;
    }
    if (touching.length === 2) {
      // Only these two touch it: the way is theirs if it goes from one to the other.
      const [a, b] = touching as [string, string];
      if ((from.has(a) && to.has(b)) || (from.has(b) && to.has(a))) {
        pairs.push([a, b]);
      }
    } else if (from.size === 1) {
      // Entered from one place only: whatever it led to was reached from there.
      pairs.push(
        ...[...to]
          .filter((place) => place !== first)
          .map((place): [string, string] => [first, place]),
      );
    }
  }
  return pairs;
}
