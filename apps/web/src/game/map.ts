/**
 * Where the reader has been, as a drawing and a list can show it. Everything here comes from the
 * places of their own games: nothing of the rest of the book is in it, not even its ids.
 */
import { textValues, type GameState } from '@bivio/engine';
import type { Book, BookText } from '../books/catalogue';

/** A neutral name for a place the story gives none. */
export type Numbered = (number: number) => string;

export interface MapNode {
  label: string;
  /** The label is a title of the book, in its language; otherwise a number. */
  titled: boolean;
  current: boolean;
  /** Reached in the game in progress; otherwise only in an earlier one. */
  thisRun: boolean;
  /** Steps from the first place, and position among those as far. */
  depth: number;
  lane: number;
  /** Ways seen from here that no game has taken. */
  untaken: number;
}

export interface MapEdge {
  /** Positions in the list of nodes. */
  from: number;
  to: number;
  thisRun: boolean;
}

export interface MapData {
  /** Those of this game in the order it reached them, then those of earlier ones. */
  nodes: MapNode[];
  edges: MapEdge[];
}

const unique = (names: readonly string[]) => [...new Set(names)];

/** The name of a section the reader has been to: `visited` are all they have, in order. */
export function placeOf(
  book: Book,
  sectionId: string,
  visited: readonly string[],
  text: BookText,
  numbered: Numbered,
  values: Readonly<Record<string, string>> = {},
): string {
  const key = book.story.sections[sectionId]?.titleKey;
  if (key !== undefined) {
    return text(key, values);
  }
  const at = visited.indexOf(sectionId);
  return numbered((at < 0 ? visited.length : at) + 1);
}

/**
 * The ways out of a place that the reader has seen there: a choice the story does not always show
 * counts only once it has been offered, as it is on the page they are reading.
 */
function seenExits(book: Book, state: GameState, sectionId: string): string[] {
  const section = book.story.sections[sectionId];
  switch (section?.type) {
    case 'choices': {
      const offered =
        sectionId === state.sectionId ? book.engine.choices(state).map((choice) => choice.id) : [];
      const always = section.choices
        .filter((choice) => !choice.showWhen && (!choice.when || choice.ifLocked === 'show'))
        .map((choice) => choice.id);
      return unique([...always, ...offered]);
    }
    case 'check':
      return ['success', 'failure'];
    case 'combat':
      return ['victory', 'defeat', ...(section.flee ? ['flee'] : [])];
    case 'input':
      return ['next'];
    default:
      return [];
  }
}

/** Steps from the first of `ids` along the ways; a place no way leads to follows the last. */
function depths(ids: readonly string[], ways: readonly (readonly [string, string])[]): number[] {
  const depth = new Map<string, number>();
  let furthest = -1;
  for (const id of ids) {
    if (depth.has(id)) {
      continue;
    }
    const queue = [id];
    depth.set(id, furthest + 1);
    for (let i = 0; i < queue.length; i += 1) {
      const from = queue[i] as string;
      const next = (depth.get(from) as number) + 1;
      for (const [start, end] of ways) {
        if (start === from && !depth.has(end)) {
          depth.set(end, next);
          queue.push(end);
        }
      }
      furthest = Math.max(furthest, depth.get(from) as number);
    }
  }
  return ids.map((id) => depth.get(id) as number);
}

export function mapOf(book: Book, state: GameState, text: BookText, numbered: Numbered): MapData {
  const known = (id: string) => Object.hasOwn(book.story.sections, id);
  const visited = unique([...state.memory.visited, ...state.visited]).filter(known);
  const thisRun = new Set(state.visited);
  const ids = unique([...state.visited, ...visited]).filter(known);
  const position = new Map(ids.map((id, index) => [id, index]));

  const all = [...state.passages, ...state.memory.passages].filter(
    ([from, , to]) => position.has(from) && position.has(to),
  );
  const taken = new Set([...state.passages, ...state.memory.passages].map(([f, e]) => `${f} ${e}`));
  const untraced = new Set(state.memory.untraced);
  const walked = new Set(state.passages.map(([from, , to]) => `${from} ${to}`));
  const ways = new Map(all.map(([from, , to]) => [`${from} ${to}`, [from, to] as const]));

  const depth = depths(ids, [...ways.values()]);
  const values = textValues(book.story, state, text);
  const lanes = new Map<number, number>();
  const nodes = ids.map((id, index): MapNode => {
    const at = depth[index] as number;
    const lane = lanes.get(at) ?? 0;
    lanes.set(at, lane + 1);
    return {
      label: placeOf(book, id, visited, text, numbered, values),
      titled: book.story.sections[id]?.titleKey !== undefined,
      current: id === state.sectionId,
      thisRun: thisRun.has(id),
      depth: at,
      lane,
      // Where ways went unrecorded, none is said not to have been taken.
      untaken: untraced.has(id)
        ? 0
        : seenExits(book, state, id).filter((exit) => !taken.has(`${id} ${exit}`)).length,
    };
  });
  const edges = [...ways].map(([key, [from, to]]): MapEdge => ({
    from: position.get(from) as number,
    to: position.get(to) as number,
    thisRun: walked.has(key),
  }));
  return { nodes, edges };
}
