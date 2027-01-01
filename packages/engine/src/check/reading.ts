/**
 * What a reading of a book comes to: the words of the pages and of the ways shown along its
 * walkthroughs, at the pace of the reader it is for. An estimate: it takes the walkthroughs for
 * typical readings, and says nothing of the time taken to choose. And how long the games played at
 * random are, which tells how much a book varies and how often it repeats itself.
 */
import { localeSchema, type Story } from '../schema';
import { finding, type CheckFinding } from './findings';
import type { Page } from './play';

export interface Reading {
  /** The words of the walkthrough in the middle, by number of words. */
  words: number;
  minutes: number;
  wordsPerMinute: number;
}

/** The least, the one in the middle and the most of some numbers. */
export interface Spread {
  least: number;
  middle: number;
  most: number;
}

/** How long a book, or a chapter, is in the games played at random that came to an ending. */
export interface Length {
  /** The games that went through it. */
  games: number;
  words: Spread;
  /** What the one in the middle takes to read. */
  minutes: number;
}

export interface Lengths extends Length {
  /** What is read more than once in the same game. */
  again: {
    /** How much of the words of the pages that is, in percent. */
    share: Spread;
    /** The texts that make the most of it, with how many games read them again. */
    texts: { key: string; games: number }[];
  };
  chapters: (Length & { id: string })[] | null;
}

/** How many of the texts read again are named. */
const NAMED = 3;

/** A declared time this many times the estimate, or this many times less, is told. */
const FAR = 2;

function pace({ letters, layout, audience }: Story): number {
  const age = audience?.minAge ?? Number.POSITIVE_INFINITY;
  if (letters === 'capitals' || layout === 'picture' || age <= 8) {
    return 60;
  }
  return age <= 12 ? 130 : 200;
}

type Count = (keys: readonly string[]) => number;

/** Counts the words of texts, in the base language: null when its locale cannot be read. */
function counter(story: Story, locales: Readonly<Record<string, unknown>>): Count | null {
  const texts = localeSchema.safeParse(locales[story.baseLanguage]);
  if (!texts.success) {
    return null;
  }
  const known = new Map<string, number>();
  const wordsOf = (key: string): number => {
    const words = known.get(key) ?? texts.data[key]?.match(/\S+/g)?.length ?? 0;
    known.set(key, words);
    return words;
  };
  return (keys) => keys.reduce((sum, key) => sum + wordsOf(key), 0);
}

const minutesFor = (story: Story, words: number) => Math.max(1, Math.round(words / pace(story)));

function spreadOf(numbers: readonly number[]): Spread {
  const sorted = [...numbers].sort((a, b) => a - b);
  const at = (place: number) => sorted[place] as number;
  return { least: at(0), middle: at(Math.floor(sorted.length / 2)), most: at(sorted.length - 1) };
}

/** How long the games are, from the pages read in each: null when there are none to go by. */
export function lengthsOf(
  story: Story,
  locales: Readonly<Record<string, unknown>>,
  read: readonly Page[][],
): Lengths | null {
  const count = counter(story, locales);
  if (!count || read.length === 0) {
    return null;
  }
  const lengthOf = (games: readonly Page[][]): Length => {
    const words = spreadOf(
      games.map((pages) => count(pages.flatMap(({ texts, ways }) => [...texts, ...ways]))),
    );
    return { games: games.length, words, minutes: minutesFor(story, words.middle) };
  };

  const repeated = new Map<string, { games: number; words: number }>();
  const shares = read.map((pages) => {
    const seen = new Set<string>();
    const twice = new Map<string, number>();
    const keys = pages.flatMap(({ texts }) => texts);
    for (const key of keys) {
      if (seen.has(key)) {
        twice.set(key, (twice.get(key) ?? 0) + count([key]));
      }
      seen.add(key);
    }
    twice.forEach((words, key) => {
      const before = repeated.get(key) ?? { games: 0, words: 0 };
      repeated.set(key, { games: before.games + 1, words: before.words + words });
    });
    const again = [...twice.values()].reduce((sum, words) => sum + words, 0);
    return Math.round((100 * again) / Math.max(1, count(keys)));
  });

  return {
    ...lengthOf(read),
    again: {
      share: spreadOf(shares),
      texts: [...repeated]
        .filter(([, { words }]) => words > 0)
        .sort(([, one], [, other]) => other.words - one.words)
        .slice(0, NAMED)
        .map(([key, { games }]) => ({ key, games })),
    },
    chapters:
      story.chapters.length === 0
        ? null
        : story.chapters.flatMap(({ id }) => {
            const inside = read
              .map((pages) => pages.filter((page) => story.sections[page.section]?.chapter === id))
              .filter((pages) => pages.length > 0);
            return inside.length > 0 ? [{ id, ...lengthOf(inside) }] : [];
          }),
  };
}

export function readingTime(
  story: Story,
  locales: Readonly<Record<string, unknown>>,
  read: readonly string[][],
): { reading: Reading | null; findings: CheckFinding[] } {
  const count = counter(story, locales);
  if (!count || read.length === 0) {
    return { reading: null, findings: [] };
  }
  const words = spreadOf(read.map(count)).middle;
  const wordsPerMinute = pace(story);
  const minutes = minutesFor(story, words);
  const declared = story.readingMinutes;
  const far = declared !== undefined && (declared * FAR < minutes || declared > minutes * FAR);
  const details = {
    declared: String(declared),
    estimate: String(minutes),
    wordsPerMinute: String(wordsPerMinute),
  };
  return {
    reading: { words, minutes, wordsPerMinute },
    findings: far ? [finding('reading-time', 'readingMinutes', details)] : [],
  };
}
