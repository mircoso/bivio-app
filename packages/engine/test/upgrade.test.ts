/** Documents written by the published build (version 1) are read by this one. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEngine } from '../src/engine';
import {
  emptyMemory,
  forgetDiscoveries,
  loadMemory,
  MEMORY_VERSION,
  rememberRun,
  resumeGame,
  serializeMemory,
} from '../src/memory';
import { parseStory } from '../src/parse';
import { loadSave, SAVE_VERSION, serializeSave } from '../src/save';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const published = JSON.parse(read('./fixtures/published-v1.json')) as {
  moves: string[];
  game: string;
  memory: string;
};
const story = parseStory(JSON.parse(read('../../../stories/glasshouse-night/story.json')));

describe('a game saved by the published build', () => {
  it('is now of a newer version', () => {
    expect(SAVE_VERSION).toBe(2);
    expect(MEMORY_VERSION).toBe(2);
  });

  it('is upgraded with no passages yet, as its first run', () => {
    const state = loadSave(story, published.game);

    expect(state).toMatchObject({ sectionId: 'shed', passages: [], run: 1 });
    expect(state.visited).toContain('vent-fixed');
    expect(state.memory).toMatchObject({ endings: ['flowering'], passages: [], era: 0 });
    expect(serializeSave(state)).toContain('"saveVersion":2');
  });

  it('goes on being played and records the road from there', () => {
    const engine = createEngine(story);
    const state = loadSave(story, published.game);

    const next = engine.reduce(state, { type: 'choose', choice: 'back' });

    expect(next.passages).toEqual([['shed', 'back', 'glasshouse']]);
    expect(loadSave(story, serializeSave(next))).toEqual(next);
  });

  it('notes the places whose ways were not being recorded', () => {
    const state = loadSave(story, published.game);
    const memory = loadMemory(story, published.memory);

    expect(memory.untraced).toEqual(memory.visited);
    expect(state.memory.untraced).toEqual(
      expect.arrayContaining([...state.visited, ...state.memory.visited]),
    );
    expect(new Set(state.memory.untraced).size).toBe(state.memory.untraced.length);
  });

  it('goes on knowing them, in this game and in those after it', () => {
    const engine = createEngine(story);
    const old = resumeGame(loadSave(story, published.game), loadMemory(story, published.memory));

    const next = engine.reduce(old, { type: 'choose', choice: 'back' });
    const remembered = rememberRun(loadMemory(story, published.memory), next);
    const again = engine.start({ seed: 2, memory: remembered });

    // Nothing is added by playing on: from now on the ways are recorded.
    expect(next.memory.untraced).toEqual(old.memory.untraced);
    expect(again.memory.untraced).toEqual(expect.arrayContaining(['shed']));
    expect(loadMemory(story, serializeMemory(remembered))).toEqual(remembered);
  });

  it('forgets them with the rest, but for the places of the game in progress', () => {
    const state = loadSave(story, published.game);
    const stored = loadMemory(story, published.memory);
    const elsewhere = stored.visited.filter((name) => !state.visited.includes(name));
    expect(elsewhere.length).toBeGreaterThan(0);

    const kept = forgetDiscoveries(stored, state).memory;

    expect([...kept.untraced].sort()).toEqual([...state.visited].sort());
    expect(forgetDiscoveries(stored).memory.untraced).toEqual([]);
  });

  it('still knows them when a kept game is taken up after everything was forgotten', () => {
    const kept = loadSave(story, published.game);
    const forgotten = forgetDiscoveries(loadMemory(story, published.memory)).memory;

    const resumed = resumeGame(kept, forgotten);

    expect([...resumed.memory.untraced].sort()).toEqual([...kept.visited].sort());
  });

  it('takes it from a game with no road at all that none of its ways were recorded', () => {
    const upgraded = loadSave(story, published.game);
    // As converted before the list of such places was written.
    const kept = { ...upgraded, memory: { ...upgraded.memory, untraced: [] } };

    const resumed = resumeGame(kept, emptyMemory(story.id));

    expect([...resumed.memory.untraced].sort()).toEqual([...kept.visited].sort());
  });

  it('adds none for a game whose road is recorded', () => {
    const engine = createEngine(story);
    const start = engine.start({ seed: 1 });
    const state = engine.reduce(start, { type: 'answer', value: 'Ada' });

    expect(resumeGame(start, emptyMemory(story.id)).memory.untraced).toEqual([]);
    expect(resumeGame(state, emptyMemory(story.id)).memory.untraced).toEqual([]);
  });

  it('starts a new game with every way recorded', () => {
    expect(emptyMemory(story.id).untraced).toEqual([]);
  });

  it('reads a memory written without the list, as one with nothing in it', () => {
    const memory = {
      storyId: story.id,
      endings: [],
      secrets: [],
      visited: ['shed'],
      passages: [],
      runs: 1,
      era: 0,
    };

    const read = loadMemory(story, JSON.stringify({ memoryVersion: 2, memory }));

    expect(read.untraced).toEqual([]);
  });

  it('keeps what was found, counting at least the runs that reached an ending', () => {
    const memory = loadMemory(story, published.memory);

    expect(memory).toMatchObject({ endings: ['flowering'], passages: [], runs: 1, era: 0 });
    expect(memory.visited).toContain('bloom');
    expect(serializeMemory(memory)).toContain('"memoryVersion":2');
  });

  it.each([
    ['save', '{"saveVersion":1,"state":null}', loadSave],
    ['memory', '{"memoryVersion":1,"memory":7}', loadMemory],
  ])('refuses a damaged version 1 %s', (_label, text, load) => {
    expect(() => load(story, text)).toThrowError(
      expect.objectContaining({ name: 'SaveError', code: 'invalid-save' }),
    );
  });
});
