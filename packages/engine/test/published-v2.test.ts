/**
 * Games saved by the published build, of the version this one writes too: they must open, be written
 * back as they were and go on as they would have there.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEngine } from '../src/engine';
import { loadMemory, serializeMemory } from '../src/memory';
import { parseStory } from '../src/parse';
import { loadSave, SAVE_VERSION, serializeSave } from '../src/save';
import type { Action } from '../src/state';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

interface Kept {
  kind: string;
  story: string;
  save: string;
  memory: string;
  /** The next action of the game, and the save the published build wrote after it. */
  move: Action | null;
  next: string | null;
}

/** One file for each book, so that a checkout holding only some books holds only their games. */
const kept = readdirSync(new URL('./fixtures/published-v2/', import.meta.url)).filter((name) =>
  name.endsWith('.json'),
);
const games = kept.flatMap(
  (name) => (JSON.parse(read(`./fixtures/published-v2/${name}`)) as { games: Kept[] }).games,
);

/** A checkout may hold only some of the books: the games of the others cannot be replayed there. */
const playable = games.filter((game) =>
  existsSync(new URL(`../../../stories/${game.story}/story.json`, import.meta.url)),
);

const engineOf = (story: string) =>
  createEngine(parseStory(JSON.parse(read(`../../../stories/${story}/story.json`))));

describe('a game of the current version saved by the published build', () => {
  it('is kept for every book at hand, in the middle of the way, of a fight and of a redirect', () => {
    expect(SAVE_VERSION).toBe(2);
    expect(kept.length).toBeGreaterThan(0);
    expect(games).toHaveLength(kept.length * 4);
    expect(playable).toEqual(games);
  });

  it.each(playable.map((game) => [game.story, game.kind, game] as const))(
    'of %s, %s, is read and written back byte for byte',
    (story, _kind, { save, memory }) => {
      const engine = engineOf(story);

      expect(serializeSave(loadSave(engine.story, save))).toBe(save);
      expect(serializeMemory(loadMemory(engine.story, memory))).toBe(memory);
    },
  );

  it.each(
    playable.filter((game) => game.move).map((game) => [game.story, game.kind, game] as const),
  )('of %s, %s, goes on as it did', (story, _kind, { save, move, next }) => {
    const engine = engineOf(story);

    const after = engine.reduce(loadSave(engine.story, save), move as Action);

    expect(serializeSave(after)).toBe(next);
  });
});
