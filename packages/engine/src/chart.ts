/**
 * What the geographic map of a book may show of a game. Everything here comes from the places the
 * reader has been to: nothing of any other is in it, not even that there is one.
 */
import { holds } from './conditions';
import { cornersOf, inside, type Corner } from './geometry';
import type { MapDefinition, Story } from './schema';
import type { GameState, Passage } from './state';
import { passagesBetween, REDIRECT } from './places';

export interface ChartPoint {
  nameKey: string;
  x: number;
  y: number;
  /** Reached in the game in progress; otherwise only in an earlier one. */
  thisRun: boolean;
  /** The reader is at it, or set out from it and is between two places. */
  here: 'at' | 'from' | null;
}

export interface ChartWay {
  /** Positions in the list of points. */
  ends: [number, number];
  walked: 'now' | 'earlier' | null;
  /** Known to the reader to be closed. */
  closed: boolean;
  /** The points it is drawn through, from the first of its ends to the second. */
  via?: Corner[];
}

/** A part of the picture that has been uncovered. */
export interface ChartArea {
  nameKey?: string;
  corners: Corner[];
  /** Uncovered in the game in progress; otherwise only in an earlier one. */
  thisRun: boolean;
  /** Uncovered by the page the reader is on, which they have just come to. */
  fresh: boolean;
}

export interface Chart {
  image: MapDefinition['image'];
  /** Those of this game in the order it reached them, then those of earlier ones. */
  points: ChartPoint[];
  ways: ChartWay[];
  /**
   * Only for a map that declares areas: those uncovered, in the order they were. All the rest of the
   * picture is to be covered.
   */
  areas?: ChartArea[];
}

/** The map of a game, or null for a book that has none. */
export function chartOf(story: Story, state: GameState): Chart | null {
  const { map } = story;
  if (!map) {
    return null;
  }
  const visited = [...state.visited, ...state.memory.visited];
  const firstAt = (sections: readonly string[], order: readonly string[]) => {
    const places = sections.map((section) => order.indexOf(section)).filter((at) => at >= 0);
    return places.length === 0 ? null : Math.min(...places);
  };
  const areas = map.areas
    ?.flatMap(({ nameKey, shape, sections }) => {
      const reached = firstAt(sections, visited);
      if (reached === null) {
        return [];
      }
      const now = firstAt(sections, state.visited);
      const area: ChartArea = {
        ...(nameKey !== undefined && { nameKey }),
        corners: cornersOf(shape),
        thisRun: now !== null,
        fresh:
          now !== null &&
          now === state.visited.length - 1 &&
          state.visited[now] === state.sectionId,
      };
      return [{ area, reached }];
    })
    .sort((a, b) => a.reached - b.reached)
    .map(({ area }) => area);
  /** On a map drawn by areas, a place is shown only where the picture is uncovered. */
  const shown = ({ x, y }: { x: number; y: number }) =>
    areas === undefined || areas.some(({ corners }) => inside(corners, x, y));
  const known = map.points
    .flatMap((point) => {
      const reached = shown(point) ? firstAt(point.sections, visited) : null;
      return reached === null
        ? []
        : [{ point, reached, thisRun: firstAt(point.sections, state.visited) !== null }];
    })
    .sort((a, b) => a.reached - b.reached);
  const position = new Map(known.map(({ point }, index) => [point.id, index]));

  const pointOf = new Map(
    map.points.flatMap((point) => point.sections.map((section) => [section, point.id] as const)),
  );
  const here = pointOf.get(state.sectionId);
  const from = here === undefined ? setOutFrom(state, pointOf, story.start) : null;

  const key = (a: string, b: string) => [a, b].sort().join(' ');
  const walked = (passages: readonly Passage[]) =>
    new Set(
      passagesBetween(passages, pointOf, story.start, state.sectionId).map(([a, b]) => key(a, b)),
    );
  const now = walked(state.passages);
  const ever = walked([...state.memory.passages, ...state.passages]);

  const ways = map.ways.flatMap(({ between: [a, b], via, closed }): ChartWay[] => {
    const ends = [position.get(a), position.get(b)];
    if (ends[0] === undefined || ends[1] === undefined) {
      return [];
    }
    const way: ChartWay = {
      ends: [Math.min(ends[0], ends[1]), Math.max(ends[0], ends[1])],
      walked: now.has(key(a, b)) ? 'now' : ever.has(key(a, b)) ? 'earlier' : null,
      closed:
        closed !== undefined &&
        closed.seenIn.some((section) => state.visited.includes(section)) &&
        (closed.while === undefined || holds(story, state, closed.while)),
      ...(via && { via: ends[0] < ends[1] ? via : [...via].reverse() }),
    };
    return way.walked !== null || way.closed ? [way] : [];
  });
  // In the order of the places shown: how the book lists its ways says nothing to the reader.
  ways.sort((one, other) => one.ends[0] - other.ends[0] || one.ends[1] - other.ends[1]);

  return {
    image: map.image,
    points: known.map(({ point: { id, nameKey, x, y }, thisRun }) => ({
      nameKey,
      x,
      y,
      thisRun,
      here: id === here ? 'at' : id === from ? 'from' : null,
    })),
    ways,
    ...(areas && { areas }),
  };
}

/**
 * The place the reader left to come to the page between places they are on, when only one can
 * have been it. There is none to tell when a page on the way there was also reached by a
 * threshold, or is where the game began: one may be there without having set out from anywhere.
 */
function setOutFrom(
  state: GameState,
  pointOf: ReadonlyMap<string, string>,
  start: string,
): string | null {
  const seen = new Set([state.sectionId]);
  const origins = new Set<string>();
  const queue = [state.sectionId];
  for (let i = 0; i < queue.length; i += 1) {
    for (const [from, exit, to] of state.passages) {
      if (to !== queue[i]) {
        continue;
      }
      if (exit === REDIRECT) {
        return null;
      }
      const point = pointOf.get(from);
      if (point !== undefined) {
        origins.add(point);
      } else if (!seen.has(from)) {
        if (from === start) {
          return null;
        }
        seen.add(from);
        queue.push(from);
      }
    }
  }
  return origins.size === 1 ? ([...origins][0] as string) : null;
}
