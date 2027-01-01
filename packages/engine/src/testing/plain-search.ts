/**
 * A plain search of every game the engine can play: every state whole but for what no rule reads,
 * every face of every die. It is what the exploration of the checker is compared with.
 */
import { chaptersOf } from '../chapters';
import { faces, riggedEngine } from '../check/dice';
import { emptyMemory } from '../memory';
import type { Dice, Story } from '../schema';
import type { Action, GameMemory, GameState } from '../state';
import { isDue, timeTriggersOf } from '../time';

/** Later days than this answer every condition of a random story alike. */
const LAST_DAY = 6;

/** Every way the dice can fall, as one list of faces for each throw. */
export function everyThrow(story: Story, state: GameState, action: Action): number[][][] {
  const section = story.sections[state.sectionId];
  const totals = (dice: Dice) =>
    Array.from({ length: dice.count * (dice.sides - 1) + 1 }, (_, i) =>
      faces(dice, dice.count + i),
    );
  if (action.type === 'roll' && section?.type === 'check') {
    return totals(section.check.dice).map((first) => [first]);
  }
  if (action.type === 'attack' && story.combat) {
    const dice = story.combat.dice;
    return totals(dice).flatMap((hero) => totals(dice).map((enemy) => [hero, enemy]));
  }
  return [[]];
}

/** The state without what no rule reads, and with the days held at the last that tells. */
export function plain(state: GameState): GameState {
  const { calendar, memory } = state;
  return {
    ...state,
    seed: 0,
    rng: 0,
    lastRoll: null,
    passages: [],
    run: 1,
    calendar: calendar && { day: Math.min(calendar.day, LAST_DAY), slot: calendar.slot },
    memory: { ...memory, passages: [], runs: 0, era: 0, untraced: [] },
  };
}

const sorted = (names: readonly string[] = []) => [...names].sort();

export const keyOf = (state: GameState) =>
  JSON.stringify([
    state.status,
    state.sectionId,
    state.stats,
    sorted(Object.entries(state.inventory).map(([item, count]) => `${item} ${count}`)),
    sorted(state.keywords),
    sorted(state.visited),
    state.calendar,
    state.enemyHealth,
    state.redirects,
    sorted(state.servedTriggers),
    state.arrival,
    state.memory.endings,
    sorted(state.memory.secrets),
    sorted(state.memory.visited),
  ]);

export interface Plain {
  entered: Set<string>;
  open: Set<string>;
  /** Those whose moment has come somewhere they work. */
  due: Set<number>;
  /** The sections of the states from which an ending can be reached, and of the others. */
  ends: Set<string>;
  locked: Set<string>;
}

/** What the search finds, or null when there are more states than the limit; `look` sees each. */
export function plainSearch(
  story: Story,
  limit: number,
  look?: (state: GameState) => void,
): Plain | null {
  const { engine, reduce } = riggedEngine(story);
  const chapters = chaptersOf(story);
  const ids = new Map<string, number>();
  const states: GameState[] = [];
  const before: number[][] = [];
  const memories = new Set<string>();
  const found: Plain = {
    entered: new Set(),
    open: new Set(),
    due: new Set(),
    ends: new Set(),
    locked: new Set(),
  };
  const newGames: GameMemory[] = [emptyMemory(story.id)];

  const add = (reached: GameState): number => {
    const state = plain(reached);
    const key = keyOf(state);
    const known = ids.get(key);
    if (known !== undefined) {
      return known;
    }
    const id = states.length;
    ids.set(key, id);
    states.push(state);
    before.push([]);
    found.entered.add(state.sectionId);
    look?.(state);
    timeTriggersOf(story).forEach((trigger, i) => {
      const works = chapters.works(trigger.to, state.sectionId);
      if (works && isDue(story, state.calendar, trigger)) {
        found.due.add(i);
      }
    });
    const memory = JSON.stringify([
      state.memory.endings,
      sorted(state.memory.secrets),
      sorted(state.memory.visited),
    ]);
    if (!memories.has(memory)) {
      memories.add(memory);
      newGames.push(state.memory);
    }
    return id;
  };

  for (let id = 0; ; id += 1) {
    while (id >= states.length && newGames.length > 0) {
      add(engine.start({ seed: 0, memory: newGames.shift() as GameMemory }));
    }
    const state = states[id];
    if (!state) {
      break;
    }
    if (states.length > limit) {
      return null;
    }
    for (const available of engine.actions(state)) {
      const action: Action =
        available.type === 'answer' ? { type: 'answer', value: 'x' } : available;
      if (action.type === 'choose') {
        found.open.add(`${state.sectionId}.${action.choice}`);
      }
      for (const dice of everyThrow(story, state, action)) {
        before[add(reduce(state, action, dice))]?.push(id);
      }
    }
  }

  const ends = states.map((state) => state.status === 'ended');
  const queue = ends.flatMap((ended, id) => (ended ? [id] : []));
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    for (const earlier of before[id] ?? []) {
      if (!ends[earlier]) {
        ends[earlier] = true;
        queue.push(earlier);
      }
    }
  }
  states.forEach((state, id) => (ends[id] ? found.ends : found.locked).add(state.sectionId));
  return found;
}
