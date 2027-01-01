/** Shape of a game in progress. It is plain JSON data, so it can be saved as it is. */
import { z } from 'zod';

const name = z.string();
const integer = z.int();
const dice = z.array(z.int().min(1));

/**
 * A way the reader has gone: from a section, by one of its ways out, to another. The way is the id
 * of a choice, the outcome of a check or a combat (`success`, `failure`, `victory`, `defeat`,
 * `flee`), `next` after an answer, or `@redirect` for a stat threshold.
 */
const passage = z.tuple([name, name, name]);

/**
 * What survives a run: kept by the application apart from the games in progress. Names are not
 * repeated, and endings are ordered by when they were last reached.
 */
export const memorySchema = z.strictObject({
  storyId: name,
  endings: z.array(name),
  secrets: z.array(name),
  /** Every section visited in any run. */
  visited: z.array(name),
  /** Every way gone in any run. */
  passages: z.array(passage),
  /** How many games have been started. */
  runs: z.int().min(0),
  /** Raised each time the reader forgets: a game of an earlier era no longer adds to the memory. */
  era: z.int().min(0),
  /**
   * Places visited while the ways were not being recorded: which were taken from them cannot be
   * told.
   */
  untraced: z.array(name).default([]),
});

const lastRoll = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('check'),
    dice,
    /** Dice plus modifier (roll-under) or plus stat (roll-over). */
    total: integer,
    /** The stat to stay under, or the difficulty to reach. */
    target: integer,
    success: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal('combat-round'),
    heroDice: dice,
    heroTotal: integer,
    enemyDice: dice,
    enemyTotal: integer,
    damaged: z.enum(['hero', 'enemy']).nullable(),
  }),
]);

export const gameStateSchema = z.strictObject({
  storyId: name,
  seed: integer,
  /** State of the seeded generator. */
  rng: z.int().min(0).max(0xffff_ffff),
  status: z.enum(['playing', 'ended']),
  sectionId: name,
  /** Sections in the order they were first visited. */
  visited: z.array(name),
  /**
   * Whether the current section was new when the reader entered it: to this game, and to every
   * game. Kept only for a story that asks; missing means that it was not new.
   */
  arrival: z.strictObject({ firstInRun: z.boolean(), firstEver: z.boolean() }).optional(),
  /** The ways gone in this run, in the order they were first gone. */
  passages: z.array(passage),
  /** Which of the games started for this book this one is, from 1. */
  run: z.int().min(1),
  stats: z.record(name, integer),
  /** Carried items and how many of each; absent means none. */
  inventory: z.record(name, z.int().min(1)),
  keywords: z.array(name),
  /** What the reader has answered, by story variable; one left without an answer is missing. */
  variables: z.record(name, z.string()),
  /** `slot` is an index into the calendar slots of the story. */
  calendar: z.strictObject({ day: z.int().min(1), slot: z.int().min(0) }).nullable(),
  /** Set only while a combat is being fought. */
  enemyHealth: z.int().min(1).nullable(),
  /** A stat threshold sends the reader here: the only action left is to continue. */
  pendingSectionId: name.nullable(),
  /**
   * While a redirect is pending, the sections redirected to since the reader's last own action,
   * the pending one last; empty otherwise.
   */
  redirects: z.array(name),
  /**
   * The thresholds on the calendar that have been served, by name. Missing when none has been:
   * books without them keep their saves as they were.
   */
  servedTriggers: z.array(name).optional(),
  /** Dice of the last action, for the reader to see. */
  lastRoll: lastRoll.nullable(),
  /** Earlier discoveries, plus those of this run: conditions read them from here. */
  memory: memorySchema,
});

export type Passage = z.output<typeof passage>;
export type GameMemory = z.output<typeof memorySchema>;
export type GameState = z.output<typeof gameStateSchema>;
export type LastRoll = z.output<typeof lastRoll>;

export type Action =
  | { type: 'choose'; choice: string }
  | { type: 'roll' }
  | { type: 'attack' }
  | { type: 'flee' }
  | { type: 'answer'; value: string }
  | { type: 'continue' };

/**
 * What can be done now. An answer is described rather than listed: any fitting text will do, and
 * none at all when it is `optional`.
 */
export type AvailableAction =
  | Exclude<Action, { type: 'answer' }>
  | { type: 'answer'; variable: string; maxLength: number; optional?: true };
