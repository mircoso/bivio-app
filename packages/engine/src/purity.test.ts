/** The reducer works on copies: nothing it is given may change. */
import { describe, expect, it } from 'vitest';
import { emptyMemory, mergeMemory } from './memory';
import { loadSave, serializeSave } from './save';
import type { Action, GameMemory, GameState } from './state';
import { engineFor, pick } from './testing/engine';
import { calendar, choice, choices, ending } from './testing/story';

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const engine = engineFor(
  {
    start: {
      type: 'input',
      textKey: 't',
      variable: 'player_name',
      onEnter: [{ type: 'discoverSecret', secret: 'map' }],
      next: { to: 'hall' },
    },
    hall: choices([
      choice('gather', 'store', {
        effects: [
          { type: 'changeStat', stat: 'money', by: 1 },
          { type: 'addItem', item: 'potion', quantity: 2 },
          { type: 'addKeyword', keyword: 'warned' },
          { type: 'discoverSecret', secret: 'door' },
          { type: 'advanceTime', slots: 2 },
        ],
      }),
    ]),
    store: choices([
      choice('use', 'end', { effects: [{ type: 'removeItem', item: 'potion', quantity: 2 }] }),
    ]),
    end: ending('victory'),
  },
  {
    calendar,
    variables: { player_name: {} },
    secrets: { map: { titleKey: 's.map' }, door: { titleKey: 's.door' } },
  },
);

const actions: Action[] = [{ type: 'answer', value: 'Ada' }, pick('gather'), pick('use')];

describe('purity', () => {
  it('leaves the memory given to a new game untouched', () => {
    const memory: GameMemory = emptyMemory('sample');

    const state = engine.start({ seed: 1, memory: deepFreeze(memory) });

    expect(state.memory.secrets).toEqual(['map']);
    expect(memory).toEqual(emptyMemory('sample'));
  });

  it('leaves every part of the previous state untouched, whatever the action changes', () => {
    let state: GameState = deepFreeze(engine.start({ seed: 1 }));

    for (const action of actions) {
      const snapshot = JSON.stringify(state);
      const next = engine.reduce(state, action);

      expect(JSON.stringify(state)).toBe(snapshot);
      state = deepFreeze(next);
    }
    expect(state).toMatchObject({
      status: 'ended',
      variables: { player_name: 'Ada' },
      keywords: ['warned'],
      calendar: { day: 1, slot: 2 },
      memory: { endings: ['victory'], secrets: ['map', 'door'] },
    });
  });

  it('forgets an item whose last units are used, so that the game can be saved', () => {
    const state = engine.replay({ seed: 1 }, actions);

    expect(state.inventory).toEqual({});
    expect(loadSave(engine.story, serializeSave(state)).inventory).toEqual({});
  });

  it('merges a secret that only the newer record has', () => {
    const run = engine.start({ seed: 1 }).memory;
    const stored: GameMemory = emptyMemory('sample');

    expect(mergeMemory(deepFreeze(stored), deepFreeze(run)).secrets).toEqual(['map']);
  });
});
