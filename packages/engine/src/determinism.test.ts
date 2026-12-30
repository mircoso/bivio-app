import { describe, expect, it } from 'vitest';
import { loadSave, serializeSave } from './save';
import type { Action } from './state';
import { engineFor, pick } from './testing/engine';
import { calendar, choice, choices, combatRules, d6, ending } from './testing/story';

const engine = engineFor(
  {
    start: { type: 'input', textKey: 't', variable: 'player_name', next: { to: 'hall' } },
    hall: choices([
      choice('prepare', 'trial', {
        effects: [
          { type: 'addItem', item: 'lamp' },
          { type: 'advanceTime', slots: 4 },
        ],
      }),
    ]),
    trial: {
      type: 'check',
      textKey: 't',
      check: { rule: 'roll-under', dice: d6(2), stat: 'skill' },
      success: { to: 'fight' },
      failure: { to: 'end' },
    },
    fight: {
      type: 'combat',
      textKey: 't',
      enemy: { nameKey: 'enemy.wolf', attack: 6, health: 4 },
      victory: { to: 'end', effects: [{ type: 'discoverSecret', secret: 'map' }] },
      defeat: { to: 'end' },
    },
    end: ending('victory'),
  },
  { combat: combatRules, calendar, variables: { player_name: {} } },
);

// A recorded game. Seed 42 rolls 1, 5, 1, 6, 1, 4, 5, 6, 1, 4: the check succeeds with 6, then the
// hero wins two rounds (14 against 11, 18 against 11).
const SEED = 42;
const ACTIONS: Action[] = [
  { type: 'answer', value: 'Ada' },
  pick('prepare'),
  { type: 'roll' },
  { type: 'attack' },
  { type: 'attack' },
];
const RECORDED_END = {
  storyId: 'sample',
  seed: 42,
  rng: 1135788988,
  status: 'ended',
  sectionId: 'end',
  visited: ['start', 'hall', 'trial', 'fight', 'end'],
  passages: [
    ['start', 'next', 'hall'],
    ['hall', 'prepare', 'trial'],
    ['trial', 'success', 'fight'],
    ['fight', 'victory', 'end'],
  ],
  run: 1,
  stats: { health: 10, skill: 7, money: 5 },
  inventory: { lamp: 1 },
  keywords: [],
  variables: { player_name: 'Ada' },
  calendar: { day: 2, slot: 1 },
  enemyHealth: null,
  pendingSectionId: null,
  redirects: [],
  lastRoll: {
    kind: 'combat-round',
    heroDice: [5, 6],
    heroTotal: 18,
    enemyDice: [1, 4],
    enemyTotal: 11,
    damaged: 'enemy',
  },
  memory: {
    storyId: 'sample',
    endings: ['victory'],
    secrets: ['map'],
    visited: ['start', 'hall', 'trial', 'fight', 'end'],
    passages: [
      ['start', 'next', 'hall'],
      ['hall', 'prepare', 'trial'],
      ['trial', 'success', 'fight'],
      ['fight', 'victory', 'end'],
    ],
    runs: 1,
    era: 0,
    untraced: [],
  },
};

describe('a recorded game', () => {
  it('replays from its seed and actions to the recorded state', () => {
    expect(engine.replay({ seed: SEED }, ACTIONS)).toEqual(RECORDED_END);
  });

  it('reaches the same state when saved and loaded after every action', () => {
    const state = ACTIONS.reduce(
      (current, action) => loadSave(engine.story, serializeSave(engine.reduce(current, action))),
      engine.start({ seed: SEED }),
    );

    expect(state).toEqual(RECORDED_END);
  });

  it('plays out differently with another seed', () => {
    const other = engine.replay({ seed: SEED + 1 }, ACTIONS.slice(0, 3));

    expect(other.lastRoll).not.toEqual(engine.replay({ seed: SEED }, ACTIONS.slice(0, 3)).lastRoll);
  });
});
