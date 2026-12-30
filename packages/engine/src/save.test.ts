import { describe, expect, it } from 'vitest';
import { emptyMemory, loadMemory, mergeMemory, serializeMemory } from './memory';
import { loadSave, serializeSave } from './save';
import type { GameState } from './state';
import { engineFor, pick } from './testing/engine';
import { calendar, choice, choices, combatRules, ending } from './testing/story';

const sections = {
  start: choices([
    choice('go', 'fight', {
      effects: [
        { type: 'addItem', item: 'lamp' },
        { type: 'addKeyword', keyword: 'warned' },
      ],
    }),
  ]),
  fight: {
    type: 'combat',
    textKey: 't',
    enemy: { nameKey: 'enemy.wolf', attack: 5, health: 8 },
    victory: { to: 'end' },
    defeat: { to: 'end' },
  },
  end: ending('victory'),
};
const overrides = { combat: combatRules, calendar };
const engine = engineFor(sections, overrides);
const story = engine.story;

// In the middle of a combat, with something in every part of the state.
const midGame = () => engine.replay({ seed: 42 }, [pick('go'), { type: 'attack' }]);

const document = (state: object, saveVersion: unknown = 2) =>
  JSON.stringify({ saveVersion, state });

const loadError = (text: string, code: string) =>
  expect(() => loadSave(story, text)).toThrowError(
    expect.objectContaining({ name: 'SaveError', code }),
  );

describe('saved games', () => {
  it('come back exactly as they were and play on the same way', () => {
    const state = midGame();

    const loaded = loadSave(story, serializeSave(state));

    expect(loaded).toEqual(state);
    expect(engine.reduce(loaded, { type: 'attack' })).toEqual(
      engine.reduce(state, { type: 'attack' }),
    );
  });

  it('record the version of the format', () => {
    expect(JSON.parse(serializeSave(midGame()))).toMatchObject({ saveVersion: 2 });
  });

  it('of a newer format are refused', () => {
    loadError(document(midGame(), 3), 'newer-save-version');
  });

  it('of a format with no migration are refused', () => {
    loadError(document(midGame(), 0), 'unsupported-save-version');
  });

  it.each([
    ['not JSON', '{"saveVersion": 2,'],
    ['without a version', JSON.stringify({ state: {} })],
    ['without a state', JSON.stringify({ saveVersion: 2 })],
    ['with a missing field', document({ ...midGame(), rng: undefined })],
    ['with an unknown field', document({ ...midGame(), cheat: true })],
    ['with an impossible generator state', document({ ...midGame(), rng: -1 })],
    [
      'with extra data around the state',
      JSON.stringify({ saveVersion: 2, state: midGame(), x: 1 }),
    ],
  ])('are refused when %s', (_label, text) => {
    loadError(text, 'invalid-save');
  });

  it('of another story are refused', () => {
    loadError(document({ ...midGame(), storyId: 'other' }), 'other-story');
  });

  it.each<[string, Partial<GameState>]>([
    ['the section no longer exists', { sectionId: 'gone', visited: ['gone'] }],
    ['a visited section no longer exists', { visited: ['start', 'gone', 'fight'] }],
    ['the current section was never visited', { visited: ['start'] }],
    ['the pending section does not exist', { pendingSectionId: 'gone' }],
    [
      'a passage goes through a section that no longer exists',
      { passages: [['start', 'go', 'gone']] },
    ],
    ['a stat is missing', { stats: { health: 10, skill: 7 } }],
    ['a stat is not declared', { stats: { health: 10, skill: 7, money: 5, luck: 1 } }],
    ['a stat is out of bounds', { stats: { health: 11, skill: 7, money: 5 } }],
    ['a stat is below its minimum', { stats: { health: 10, skill: 7, money: -1 } }],
    ['an item is not declared', { inventory: { rope: 1 } }],
    ['a keyword is not declared', { keywords: ['brave'] }],
    ['the calendar is missing', { calendar: null }],
    ['the time slot does not exist', { calendar: { day: 1, slot: 3 } }],
    ['a combat has no enemy', { enemyHealth: null }],
    ['the enemy is stronger than declared', { enemyHealth: 9 }],
    ['the game is marked as ended outside an ending', { status: 'ended', enemyHealth: null }],
    ['an ending is still in play', { sectionId: 'end', visited: ['end'], enemyHealth: null }],
    ['there is an enemy outside combat', { sectionId: 'start' }],
    ['the memory belongs to another story', { memory: emptyMemory('x') }],
  ])('are refused when %s', (_label, change) => {
    loadError(document({ ...midGame(), ...change }), 'incompatible-save');
  });

  it('are refused when the story no longer has a calendar', () => {
    const without = engineFor(sections, { combat: combatRules }).story;

    expect(() => loadSave(without, serializeSave(midGame()))).toThrowError(
      expect.objectContaining({ code: 'incompatible-save' }),
    );
  });

  it('keep memories of endings the story no longer has', () => {
    const state = midGame();
    const memory = { ...state.memory, endings: ['removed'] };

    expect(loadSave(story, document({ ...state, memory })).memory.endings).toEqual(['removed']);
  });

  it('name what does not match', () => {
    expect(() => loadSave(story, document({ ...midGame(), inventory: { rope: 1 } }))).toThrowError(
      expect.objectContaining({
        issues: [{ path: 'inventory.rope', message: expect.any(String) }],
      }),
    );
  });
});

describe('cross-run memory', () => {
  const memory = {
    ...emptyMemory('sample'),
    endings: ['victory'],
    secrets: ['map'],
    visited: ['end'],
  };
  const memoryError = (text: string, code: string) =>
    expect(() => loadMemory(story, text)).toThrowError(
      expect.objectContaining({ name: 'SaveError', code }),
    );

  it('is saved on its own with a version and comes back unchanged', () => {
    const text = serializeMemory(memory);

    expect(JSON.parse(text)).toMatchObject({ memoryVersion: 2 });
    expect(loadMemory(story, text)).toEqual(memory);
  });

  it.each([
    ['newer', JSON.stringify({ memoryVersion: 3, memory }), 'newer-save-version'],
    ['unmigratable', JSON.stringify({ memoryVersion: 0, memory }), 'unsupported-save-version'],
    ['broken', 'nonsense', 'invalid-save'],
    [
      'misshapen',
      JSON.stringify({ memoryVersion: 2, memory: { storyId: 'sample' } }),
      'invalid-save',
    ],
    [
      'foreign',
      JSON.stringify({ memoryVersion: 2, memory: { ...memory, storyId: 'other' } }),
      'other-story',
    ],
  ])('is refused when %s', (_label, text, code) => {
    memoryError(text, code);
  });

  it('merges two records without repeating anything', () => {
    const other = {
      ...emptyMemory('sample'),
      endings: ['defeat', 'victory'],
      secrets: ['door'],
      visited: ['end', 'start'],
    };

    expect(mergeMemory(memory, other)).toEqual({
      ...emptyMemory('sample'),
      endings: ['defeat', 'victory'],
      secrets: ['map', 'door'],
      visited: ['end', 'start'],
    });
  });

  it('does not merge records of different stories', () => {
    expect(() => mergeMemory(memory, { ...memory, storyId: 'other' })).toThrowError(
      expect.objectContaining({ code: 'memory-story-mismatch' }),
    );
  });
});

describe('seeds outside the range of the generator state', () => {
  it.each([
    [-1, 0xffff_ffff],
    [2 ** 40 + 3, 3],
  ])('keeps seed %s as given and reduces it for the generator', (seed, rng) => {
    const engine = engineFor({ start: choices([choice('go', 'end')]), end: ending('victory') });
    const state = engine.start({ seed });

    expect(state).toMatchObject({ seed, rng });
    expect(loadSave(engine.story, serializeSave(state))).toEqual(state);
  });
});
