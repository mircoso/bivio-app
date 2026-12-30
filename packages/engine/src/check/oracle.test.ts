/**
 * What the explorer finds with its shortcuts, against a plain search of every game the engine can
 * play: every state whole but for what no rule reads, every face of every die. Small random stories
 * with everything the format offers.
 */
import { describe, expect, it } from 'vitest';
import { emptyMemory } from '../memory';
import { parseStory } from '../parse';
import type { Dice, Story } from '../schema';
import type { Action, GameMemory, GameState } from '../state';
import { randomStoryWithAdditions } from '../testing/random-story';
import { isDue, timeTriggersOf } from '../time';
import { faces, riggedEngine } from './dice';
import { explore } from './explore';

/** Later days than this answer every condition of a random story alike. */
const LAST_DAY = 6;

/** Every way the dice can fall, as one list of faces for each throw. */
function everyThrow(story: Story, state: GameState, action: Action): number[][][] {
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
function plain(state: GameState): GameState {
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

const keyOf = (state: GameState) =>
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

interface Plain {
  entered: Set<string>;
  open: Set<string>;
  due: Set<number>;
  /** The sections of the states from which no ending can be reached. */
  locked: Set<string>;
}

function search(story: Story, limit: number): Plain | null {
  const { engine, reduce } = riggedEngine(story);
  const ids = new Map<string, number>();
  const states: GameState[] = [];
  const before: number[][] = [];
  const memories = new Set<string>();
  const found: Plain = { entered: new Set(), open: new Set(), due: new Set(), locked: new Set() };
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
    timeTriggersOf(story).forEach((trigger, i) => {
      if (isDue(story, state.calendar, trigger)) {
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
  states.forEach((state, id) => !ends[id] && found.locked.add(state.sectionId));
  return found;
}

const list = (names: Iterable<string | number>) => [...names].map(String).sort();

describe('the exploration against a plain search of the engine', () => {
  it('finds the same places, choices, thresholds and dead ends in random stories', () => {
    let compared = 0;
    let withLocks = 0;
    let withThresholdsMissed = 0;
    for (let seed = 1; seed <= 500; seed += 1) {
      const story = parseStory(randomStoryWithAdditions(seed, 5 + (seed % 5)));
      const whole = search(story, 60_000);
      if (!whole) {
        continue;
      }
      const result = explore(story, 500_000, new Set());
      const findings = result.findings.map(({ code, location }) => ({ code, path: location.path }));
      const paths = (code: string) =>
        findings.filter((found) => found.code === code).map((found) => found.path);
      const at = `seed ${seed}`;

      expect(result.complete, at).toBe(true);
      expect(list(result.entered), at).toEqual(list(whole.entered));
      expect(list(result.open), at).toEqual(list(whole.open));
      expect(list(paths('soft-lock')), at).toEqual(
        list([...whole.locked].map((name) => `sections.${name}`)),
      );
      // Those no game can ever reach are reported with the story, not by the exploration.
      const missed = timeTriggersOf(story)
        .map((_, i) => i)
        .filter((i) => !whole.due.has(i));
      for (const path of paths('threshold-never-reached')) {
        expect(
          missed.map((i) => `calendar.triggers.${i}`),
          at,
        ).toContain(path);
      }
      compared += 1;
      withLocks += whole.locked.size > 0 ? 1 : 0;
      withThresholdsMissed += missed.length > 0 ? 1 : 0;
    }
    // Enough of them are small enough to be searched whole, and they are not all sound.
    expect(compared).toBeGreaterThan(300);
    expect(withLocks).toBeGreaterThan(20);
    expect(withThresholdsMissed).toBeGreaterThan(5);
  }, 240_000);
});
