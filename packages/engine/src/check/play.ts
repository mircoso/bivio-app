/**
 * Games played through the engine: those an author wrote down, which must still reach what they
 * say, and games played at random. Together they show that parts of a book can be played; they
 * never show that nothing is wrong with it.
 */
import { z } from 'zod';
import { holds } from '../conditions';
import { emptyMemory } from '../memory';
import { toIssues } from '../parse';
import { rollDice } from '../rng';
import type { Condition, Story } from '../schema';
import type { Action, GameMemory, GameState } from '../state';
import { highest, lowest, riggedEngine, type RiggedEngine } from './dice';
import { finding, type CheckFinding } from './findings';

const walkthroughSchema = z.strictObject({
  name: z.string().min(1),
  seed: z.int().default(1),
  /** What earlier games are taken to have found: the latest ending last. */
  endings: z.array(z.string()).default([]),
  secrets: z.array(z.string()).default([]),
  /** Sections earlier games are taken to have visited. */
  visited: z.array(z.string()).default([]),
  /**
   * What the reader does, one step at a time, read according to the section they are in: the id
   * of a choice; `roll`, `roll:success` or `roll:failure`; `attack`, `attack:win`, `attack:lose`
   * or `flee`; `answer:` followed by the answer; `continue` to follow a threshold.
   */
  actions: z.array(z.string().min(1)).max(10_000),
  /** Where the game must be after the last step: ended in this ending, or in this section. */
  reach: z.union([z.strictObject({ ending: z.string() }), z.strictObject({ section: z.string() })]),
});
type Walkthrough = z.output<typeof walkthroughSchema>;

const fileSchema = z.strictObject({ walkthroughs: z.array(walkthroughSchema) });

const FILE = 'walkthroughs.json';

/** How many steps a game played at random may take before it is left there. */
const MAX_STEPS = 1000;

/** What games have gone through. */
export interface Exercised {
  sections: Set<string>;
  /** As `section.choice`. */
  choices: Set<string>;
  endings: Set<string>;
  /** The texts with a condition that were read, as `section.place`: see `conditionalTexts`. */
  texts: Set<string>;
}

export const nothingExercised = (): Exercised => ({
  sections: new Set(),
  choices: new Set(),
  endings: new Set(),
  texts: new Set(),
});

/** A text shown only in some games: a part of the body of a section, by its place in it. */
export interface ConditionalText {
  section: string;
  place: number;
  condition: Condition;
}

export const conditionalTexts = (story: Story): ConditionalText[] =>
  Object.entries(story.sections).flatMap(([section, { body = [] }]) =>
    body.flatMap(({ when }, place) => (when ? [{ section, place, condition: when }] : [])),
  );

function note(into: Exercised, story: Story, state: GameState, choice?: string): void {
  if (choice !== undefined) {
    into.choices.add(choice);
  }
  into.sections.add(state.sectionId);
  const section = story.sections[state.sectionId];
  if (state.status === 'ended' && section?.type === 'ending') {
    into.endings.add(section.ending);
  }
  section?.body?.forEach(({ when }, place) => {
    if (when && holds(story, state, when)) {
      into.texts.add(`${state.sectionId}.${place}`);
    }
  });
}

/** The state after a written step, or why the step cannot be taken. */
function step(
  rigged: RiggedEngine,
  state: GameState,
  written: string,
): GameState | 'not-possible' | 'impossible' {
  const { engine, reduce } = rigged;
  const story = engine.story;
  const section = story.sections[state.sectionId];
  const open = engine.actions(state);
  const offers = (type: Action['type']) => open.some((action) => action.type === type);
  const [word = '', ...rest] = written.split(':');
  const wanted = rest.join(':');

  if (offers('choose')) {
    return open.some((action) => action.type === 'choose' && action.choice === written)
      ? reduce(state, { type: 'choose', choice: written })
      : 'not-possible';
  }
  if (word === 'continue' && written === 'continue') {
    return offers('continue') ? reduce(state, { type: 'continue' }) : 'not-possible';
  }
  if (word === 'answer' && offers('answer') && written.startsWith('answer:')) {
    return reduce(state, { type: 'answer', value: wanted });
  }
  if (word === 'flee' && written === 'flee') {
    return offers('flee') ? reduce(state, { type: 'flee' }) : 'not-possible';
  }
  if (word === 'roll' && offers('roll') && section?.type === 'check') {
    if (written === 'roll') {
      return reduce(state, { type: 'roll' });
    }
    if (wanted !== 'success' && wanted !== 'failure') {
      return 'not-possible';
    }
    const { dice } = section.check;
    for (const values of [lowest(dice), highest(dice)]) {
      const after = reduce(state, { type: 'roll' }, [values]);
      if (after.lastRoll?.kind === 'check' && after.lastRoll.success === (wanted === 'success')) {
        return after;
      }
    }
    return 'impossible';
  }
  if (word === 'attack' && offers('attack') && story.combat) {
    if (written === 'attack') {
      return reduce(state, { type: 'attack' });
    }
    if (wanted !== 'win' && wanted !== 'lose') {
      return 'not-possible';
    }
    const { dice } = story.combat;
    const throws = [highest(dice), lowest(dice)];
    const after = reduce(state, { type: 'attack' }, wanted === 'win' ? throws : throws.reverse());
    const hurt = wanted === 'win' ? 'enemy' : 'hero';
    return after.lastRoll?.kind === 'combat-round' && after.lastRoll.damaged === hurt
      ? after
      : 'impossible';
  }
  return 'not-possible';
}

/** Names a walkthrough uses that the story does not have. */
function unknownNames(story: Story, { endings, secrets, visited, reach }: Walkthrough): boolean {
  const known = (table: object, name: string) => Object.hasOwn(table, name);
  return (
    !endings.every((name) => known(story.endings, name)) ||
    !secrets.every((name) => known(story.secrets, name)) ||
    !visited.every((name) => known(story.sections, name)) ||
    ('ending' in reach
      ? !known(story.endings, reach.ending)
      : !known(story.sections, reach.section))
  );
}

/** A page as read in a game: the keys of its texts, and those of the ways it shows. */
export interface Page {
  section: string;
  texts: string[];
  ways: string[];
}

/** The ways a page shows: none while the reader is being taken elsewhere. */
function waysShown({ engine }: RiggedEngine, state: GameState): string[] {
  const section = engine.story.sections[state.sectionId];
  return state.status === 'playing' &&
    state.pendingSectionId === null &&
    section?.type === 'choices'
    ? engine.choices(state).map((choice) => choice.textKey)
    : [];
}

/** The text keys a reader reads on a page: its own and those of the ways it shows. */
function pageKeys(rigged: RiggedEngine, state: GameState): string[] {
  return [...rigged.engine.text(state), ...waysShown(rigged, state)];
}

/** Plays one walkthrough: what went wrong, if anything did. `read` gets the keys of each page. */
function replay(
  rigged: RiggedEngine,
  walk: Walkthrough,
  exercised: Exercised,
  read: string[],
): Record<string, string> | null {
  const story = rigged.engine.story;
  if (unknownNames(story, walk)) {
    return { problem: 'unknown-name' };
  }
  const { endings, secrets, visited } = walk;
  const memory = { ...emptyMemory(story.id), endings, secrets, visited };
  // That some game has found what the walkthrough is given is its author's word: what it goes
  // through counts, but the texts it reads are no proof that a game can read them.
  const given = endings.length + secrets.length + visited.length > 0;
  const noted = given ? { ...exercised, texts: new Set<string>() } : exercised;
  let state = rigged.engine.start({ seed: walk.seed, memory });
  note(noted, story, state);
  read.push(...pageKeys(rigged, state));
  for (const [i, written] of walk.actions.entries()) {
    const after = step(rigged, state, written);
    if (typeof after === 'string') {
      return { problem: after, step: String(i + 1), action: written, section: state.sectionId };
    }
    const chose =
      story.sections[state.sectionId]?.type === 'choices' && state.pendingSectionId === null;
    note(noted, story, after, chose ? `${state.sectionId}.${written}` : undefined);
    state = after;
    read.push(...pageKeys(rigged, state));
  }
  const { reach } = walk;
  const section = story.sections[state.sectionId];
  const reached =
    'section' in reach
      ? state.sectionId === reach.section
      : state.status === 'ended' && section?.type === 'ending' && section.ending === reach.ending;
  return reached ? null : { problem: 'wrong-end', section: state.sectionId };
}

export interface WalkthroughResult {
  findings: CheckFinding[];
  passed: number;
  total: number;
  /** The text keys read along each walkthrough that passed, page after page. */
  read: string[][];
}

/** Plays the walkthroughs of a book, from the parsed content of `walkthroughs.json`. */
export function playWalkthroughs(
  story: Story,
  document: unknown,
  exercised: Exercised,
): WalkthroughResult {
  const parsed = fileSchema.safeParse(document);
  if (!parsed.success) {
    return {
      findings: toIssues(parsed.error).map(({ path, message }) => ({
        ...finding('invalid-walkthroughs', path, { message }),
        location: { file: FILE, path },
      })),
      passed: 0,
      total: 0,
      read: [],
    };
  }
  const rigged = riggedEngine(story);
  const read: string[][] = [];
  const findings = parsed.data.walkthroughs.flatMap((walk, i): CheckFinding[] => {
    const keys: string[] = [];
    const problem = replay(rigged, walk, exercised, keys);
    if (!problem) {
      read.push(keys);
    }
    return problem
      ? [
          {
            ...finding('walkthrough-failed', '', { name: walk.name, ...problem }),
            location: { file: FILE, path: `walkthroughs.${i}` },
          },
        ]
      : [];
  });
  const total = parsed.data.walkthroughs.length;
  return { findings, passed: total - findings.length, total, read };
}

export interface RandomPlay {
  /** The places with nothing to do that games came to. */
  findings: CheckFinding[];
  /** The pages of each game that came to an ending, in order. */
  read: Page[][];
}

/**
 * Plays `games` games taking every action at random, each starting with what the earlier ones
 * found, as a reader who plays again. The same seed plays the same games. A game that comes to a
 * place with nothing to do is reported.
 */
export function playAtRandom(
  story: Story,
  games: number,
  seed: number,
  exercised: Exercised,
): RandomPlay {
  const rigged = riggedEngine(story);
  const { engine, reduce } = rigged;
  const read: Page[][] = [];
  const pageOf = (state: GameState): Page => ({
    section: state.sectionId,
    texts: engine.text(state),
    ways: waysShown(rigged, state),
  });
  const stuck = new Map<string, CheckFinding>();
  let picks = seed >>> 0;
  const pick = <T>(list: readonly T[]): T => {
    if (list.length === 1) {
      return list[0] as T;
    }
    const rolled = rollDice(picks, { count: 1, sides: list.length });
    picks = rolled.state;
    return list[(rolled.values[0] as number) - 1] as T;
  };

  let memory: GameMemory = emptyMemory(story.id);
  for (let game = 0; game < games; game += 1) {
    // Every other game starts afresh, or what only a first game shows would be seen once.
    if (game % 2 === 0) {
      memory = emptyMemory(story.id);
    }
    let state = engine.start({ seed: (seed + game) | 0, memory });
    note(exercised, story, state);
    const taken: string[] = [];
    const pages = [pageOf(state)];
    for (let steps = 0; steps < MAX_STEPS && state.status === 'playing'; steps += 1) {
      const open = engine.actions(state);
      if (open.length === 0) {
        if (!stuck.has(state.sectionId)) {
          const details = { actions: taken.join(' > '), memory: 'a game played at random' };
          stuck.set(state.sectionId, finding('soft-lock', `sections.${state.sectionId}`, details));
        }
        break;
      }
      const available = pick(open);
      const action: Action =
        available.type === 'answer' ? { type: 'answer', value: 'x' } : available;
      const choice = action.type === 'choose' ? `${state.sectionId}.${action.choice}` : undefined;
      taken.push(action.type === 'choose' ? action.choice : action.type);
      const before = state.sectionId;
      state = reduce(state, action);
      note(exercised, story, state, choice);
      // A round of a fight that goes on leaves the reader on the same page.
      if (action.type !== 'attack' || state.sectionId !== before) {
        pages.push(pageOf(state));
      }
    }
    if (state.status === 'ended') {
      read.push(pages);
    }
    memory = state.memory;
  }
  return { findings: [...stuck.values()], read };
}
