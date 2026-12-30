/**
 * Saved games. A save is loaded only if it is of a readable version, well formed and consistent
 * with the story: anything else is refused with a `SaveError`.
 */
import { z } from 'zod';
import { SaveError, type Issue } from './errors';
import { normaliseMemory, upgradeMemoryData } from './memory';
import { readDocument, type Migration } from './migrate';
import { toIssues } from './parse';
import type { Story } from './schema';
import { gameStateSchema, type GameState } from './state';
import { readAnswer } from './text';

export const SAVE_VERSION = 2;

/** Version 1 had no passages and no number of the run; its memory was of version 1. */
const SAVE_MIGRATIONS: Readonly<Record<number, Migration>> = {
  1: (document) => {
    const state = document.state as Record<string, unknown>;
    const memory = upgradeMemoryData(state.memory) as { runs: number; untraced: string[] };
    const walked = Array.isArray(state.visited) ? (state.visited as string[]) : [];
    return {
      ...document,
      state: {
        ...state,
        passages: [],
        run: 1,
        // This game is one of those started, whether or not an ending was reached before it.
        memory: {
          ...memory,
          runs: Math.max(memory.runs, 1),
          untraced: Array.isArray(memory.untraced) ? [...memory.untraced, ...walked] : walked,
        },
      },
    };
  },
};

const saveDocument = z.strictObject({
  saveVersion: z.literal(SAVE_VERSION),
  state: gameStateSchema,
});

export function serializeSave(state: GameState): string {
  return JSON.stringify({ saveVersion: SAVE_VERSION, state });
}

/** Where the state no longer agrees with the story, for instance after the book was updated. */
function findMismatches(story: Story, state: GameState): Issue[] {
  const issues: Issue[] = [];
  const check = (ok: boolean, path: string, message: string) => {
    if (!ok) {
      issues.push({ path, message });
    }
  };
  const isSection = (name: string) => Object.hasOwn(story.sections, name);

  check(isSection(state.sectionId), 'sectionId', 'Unknown section');
  check(state.visited.every(isSection), 'visited', 'Unknown section');
  check(
    state.passages.every(([from, , to]) => isSection(from) && isSection(to)),
    'passages',
    'Unknown section',
  );
  check(state.visited.includes(state.sectionId), 'visited', 'The current section is missing');
  check(
    state.pendingSectionId === null || isSection(state.pendingSectionId),
    'pendingSectionId',
    'Unknown section',
  );

  check(
    state.redirects.every(isSection) &&
      new Set(state.redirects).size === state.redirects.length &&
      (state.redirects.at(-1) ?? null) === state.pendingSectionId,
    'redirects',
    'Does not match the pending section',
  );

  for (const [name, { min, max }] of Object.entries(story.stats)) {
    const value = state.stats[name];
    check(
      value !== undefined && value >= min && value <= (max ?? value),
      `stats.${name}`,
      'Missing or out of bounds',
    );
  }
  for (const name of Object.keys(state.stats)) {
    check(Object.hasOwn(story.stats, name), `stats.${name}`, 'Unknown stat');
  }
  for (const [name, quantity] of Object.entries(state.inventory)) {
    check(Object.hasOwn(story.items, name), `inventory.${name}`, 'Unknown item');
    const max = Object.hasOwn(story.items, name) ? story.items[name]?.max : undefined;
    check(quantity <= (max ?? quantity), `inventory.${name}`, 'More than can be carried');
  }
  check(
    state.keywords.every((name) => story.keywords.includes(name)),
    'keywords',
    'Unknown keyword',
  );

  for (const [name, value] of Object.entries(state.variables)) {
    const variable = Object.hasOwn(story.variables, name) ? story.variables[name] : undefined;
    check(
      variable !== undefined && readAnswer(value, variable.maxLength) === value,
      `variables.${name}`,
      'Unknown variable or unacceptable value',
    );
  }

  check(
    !state.arrival?.firstEver || state.arrival.firstInRun,
    'arrival',
    'New to every game but not to this one',
  );

  const slots = story.calendar?.slots.length;
  check(
    state.calendar === null ? slots === undefined : state.calendar.slot < (slots ?? 0),
    'calendar',
    'Does not match the calendar of the story',
  );

  const section = isSection(state.sectionId) ? story.sections[state.sectionId] : undefined;
  if (section) {
    const active = state.pendingSectionId === null;
    check(
      (state.status === 'ended') === (active && section.type === 'ending'),
      'status',
      'Does not match the current section',
    );
    const enemy = active && section.type === 'combat' ? section.enemy : undefined;
    check(
      enemy
        ? state.enemyHealth !== null && state.enemyHealth <= enemy.health
        : state.enemyHealth === null,
      'enemyHealth',
      'Does not match the current section',
    );
  }
  check(state.memory.storyId === story.id, 'memory.storyId', 'Memory of another story');

  return issues;
}

export function loadSave(story: Story, text: string): GameState {
  const document = readDocument(text, {
    versionKey: 'saveVersion',
    currentVersion: SAVE_VERSION,
    migrations: SAVE_MIGRATIONS,
  });
  const result = saveDocument.safeParse(document);
  if (!result.success) {
    throw new SaveError('invalid-save', 'Invalid save', toIssues(result.error));
  }

  const { state } = result.data;
  if (state.storyId !== story.id) {
    throw new SaveError('other-story', `The save belongs to "${state.storyId}"`);
  }
  const mismatches = findMismatches(story, state);
  if (mismatches.length > 0) {
    throw new SaveError('incompatible-save', 'The save does not match the story', mismatches);
  }
  return { ...state, memory: normaliseMemory(state.memory) };
}
