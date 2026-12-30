/** Cross-run memory: what has been found in every game of a book, saved apart from the games. */
import { z } from 'zod';
import { EngineError, SaveError } from './errors';
import { readDocument, type Migration } from './migrate';
import { toIssues } from './parse';
import { memorySchema, type GameMemory, type GameState, type Passage } from './state';

export const MEMORY_VERSION = 2;

/**
 * Version 1 had no passages, runs or eras. Which passages were gone cannot be told, so what was
 * visited is noted as such; each ending reached means at least one game.
 */
export function upgradeMemoryData(memory: unknown): Record<string, unknown> {
  const old = memory as { endings: unknown[]; visited: unknown };
  return {
    ...old,
    passages: [],
    runs: new Set(old.endings).size,
    era: 0,
    untraced: old.visited,
  };
}

const MEMORY_MIGRATIONS: Readonly<Record<number, Migration>> = {
  1: (document) => ({ ...document, memory: upgradeMemoryData(document.memory) }),
};

const memoryDocument = z.strictObject({
  memoryVersion: z.literal(MEMORY_VERSION),
  memory: memorySchema,
});

export function emptyMemory(storyId: string): GameMemory {
  return {
    storyId,
    endings: [],
    secrets: [],
    visited: [],
    passages: [],
    runs: 0,
    era: 0,
    untraced: [],
  };
}

const unique = (names: readonly string[]) => [...new Set(names)];
const uniquePassages = (passages: readonly Passage[]) => [
  ...new Map(passages.map((passage) => [passage.join(' '), passage])).values(),
];

/** A copy without repetitions; an ending keeps the place of its latest occurrence. */
export function normaliseMemory(memory: GameMemory): GameMemory {
  return {
    storyId: memory.storyId,
    endings: unique([...memory.endings].reverse()).reverse(),
    secrets: unique(memory.secrets),
    visited: unique(memory.visited),
    passages: uniquePassages(memory.passages),
    runs: memory.runs,
    era: memory.era,
    untraced: unique(memory.untraced),
  };
}

function checkSameStory(first: GameMemory, second: GameMemory): void {
  if (first.storyId !== second.storyId) {
    throw new EngineError('memory-story-mismatch', 'Memories of different stories');
  }
}

/**
 * Joins two records. The endings of `newer` count as reached after those only in `older`. Of two
 * eras only the later one is kept: what was forgotten does not come back.
 */
export function mergeMemory(older: GameMemory, newer: GameMemory): GameMemory {
  checkSameStory(older, newer);
  if (older.era !== newer.era) {
    return normaliseMemory(older.era > newer.era ? older : newer);
  }
  return normaliseMemory({
    storyId: older.storyId,
    endings: [...older.endings, ...newer.endings],
    secrets: [...older.secrets, ...newer.secrets],
    visited: [...older.visited, ...newer.visited],
    passages: [...older.passages, ...newer.passages],
    runs: Math.max(older.runs, newer.runs),
    era: older.era,
    untraced: [...older.untraced, ...newer.untraced],
  });
}

/** What the memory is told of a game. */
interface Progress {
  status: GameState['status'];
  memory: GameMemory;
  visited?: GameState['visited'];
  passages?: GameState['passages'];
}

/**
 * The stored memory after a game has progressed. Unlike `mergeMemory` it is not affected by how
 * old the copy of the memory carried by the game is: only the ending the game has just reached
 * becomes the latest one. A game of an era since forgotten adds nothing.
 */
export function rememberRun(stored: GameMemory, state: Progress): GameMemory {
  const run = state.memory;
  checkSameStory(stored, run);
  if (run.era < stored.era) {
    return normaliseMemory(stored);
  }
  const kept = run.era > stored.era ? emptyMemory(stored.storyId) : stored;
  const reached = state.status === 'ended' ? run.endings.slice(-1) : [];
  return normaliseMemory({
    storyId: stored.storyId,
    endings: [...run.endings, ...kept.endings, ...reached],
    secrets: [...kept.secrets, ...run.secrets],
    visited: [...kept.visited, ...run.visited, ...(state.visited ?? [])],
    passages: [...kept.passages, ...run.passages, ...(state.passages ?? [])],
    runs: Math.max(kept.runs, run.runs),
    era: run.era,
    untraced: [...kept.untraced, ...run.untraced],
  });
}

/**
 * The places of a game whose ways were not recorded. A game that has been to several places with no
 * way between them was saved before ways were recorded, whatever its memory says.
 */
function untracedOf(state: GameState): string[] {
  if (state.passages.length === 0 && state.visited.length > 1) {
    return state.visited;
  }
  return state.visited.filter((name) => state.memory.untraced.includes(name));
}

/**
 * A saved game taken up again with what is remembered now: what it had found and what has been
 * found since. Its own road counts also where the reader has forgotten since it was saved, and so
 * does what is not known of that road.
 */
export function resumeGame(state: GameState, remembered: GameMemory): GameState {
  const memory = mergeMemory(state.memory, remembered);
  return {
    ...state,
    memory: normaliseMemory({
      ...memory,
      visited: [...memory.visited, ...state.visited],
      passages: [...memory.passages, ...state.passages],
      untraced: [...memory.untraced, ...untracedOf(state)],
    }),
  };
}

/**
 * Forgets what was found: a new era, in which only the number of games is kept. The game in
 * progress, if any, keeps what it has walked itself and none of the endings and secrets.
 */
export function forgetDiscoveries(stored: GameMemory): { memory: GameMemory };
export function forgetDiscoveries(
  stored: GameMemory,
  state: GameState,
): { memory: GameMemory; state: GameState };
export function forgetDiscoveries(
  stored: GameMemory,
  state?: GameState,
): { memory: GameMemory; state?: GameState } {
  const untraced = new Set([...stored.untraced, ...(state?.memory.untraced ?? [])]);
  const memory: GameMemory = {
    ...emptyMemory(stored.storyId),
    untraced: (state?.visited ?? []).filter((name) => untraced.has(name)),
    visited: [...(state?.visited ?? [])],
    passages: [...(state?.passages ?? [])],
    runs: Math.max(stored.runs, state?.run ?? 0),
    era: Math.max(stored.era, state?.memory.era ?? 0) + 1,
  };
  return state ? { memory, state: { ...state, memory } } : { memory };
}

export function serializeMemory(memory: GameMemory): string {
  return JSON.stringify({ memoryVersion: MEMORY_VERSION, memory });
}

/** Names the story no longer declares are kept: an update must not wipe what was found. */
export function loadMemory(story: { id: string }, text: string): GameMemory {
  const document = readDocument(text, {
    versionKey: 'memoryVersion',
    currentVersion: MEMORY_VERSION,
    migrations: MEMORY_MIGRATIONS,
  });
  const result = memoryDocument.safeParse(document);
  if (!result.success) {
    throw new SaveError('invalid-save', 'Invalid memory', toIssues(result.error));
  }
  const { memory } = result.data;
  if (memory.storyId !== story.id) {
    throw new SaveError('other-story', `The memory belongs to "${memory.storyId}"`);
  }
  return normaliseMemory(memory);
}
