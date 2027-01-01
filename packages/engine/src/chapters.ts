/**
 * The chapters of a book: where each section belongs, which thresholds work in it, and what of a
 * game crosses into the next. The rules are on `chapter` in the schema.
 */
import { lookup, quantityOf } from './lookup';
import type { Chapter, Story } from './schema';
import type { GameState } from './state';

export interface Chapters {
  /** The place of the chapter of a section in the book; 0 in a book without chapters. */
  indexOf(section: string): number;
  /** The chapter that going from a section to another begins, if it begins one. */
  begun(from: string, to: string): Chapter | null;
  /** The chapter, after the first, that a section is the start of. */
  openedBy(section: string): Chapter | null;
  /** Whether a threshold to `target` works while the reader is in `section`. */
  works(target: string, section: string): boolean;
}

const WHOLE: Chapters = {
  indexOf: () => 0,
  begun: () => null,
  openedBy: () => null,
  works: () => true,
};

export function chaptersOf(story: Story): Chapters {
  const { chapters } = story;
  if (chapters.length === 0) {
    return WHOLE;
  }
  const places = new Map(chapters.map((chapter, index) => [chapter.id, index]));
  const indexes = new Map(
    Object.entries(story.sections).map(([name, { chapter = '' }]) => [
      name,
      places.get(chapter) ?? 0,
    ]),
  );
  const openings = new Map(chapters.slice(1).map((chapter) => [chapter.start, chapter]));
  const indexOf = (section: string) => indexes.get(section) ?? 0;
  const openedBy = (section: string) => openings.get(section) ?? null;
  return {
    indexOf,
    openedBy,
    begun: (from, to) =>
      indexOf(from) === indexOf(to) ? null : (chapters[indexOf(to)] as Chapter),
    works: (target, section) =>
      openedBy(target) ? indexOf(section) < indexOf(target) : indexOf(section) === indexOf(target),
  };
}

/**
 * Whether `visited` can hold for a section while the reader is in another: in the same chapter, as
 * all are in a book without chapters, or in one that carries the visit.
 */
export function remembers(story: Story, visited: string, at: string): boolean {
  const { chapter } = lookup(story.sections, at);
  return (
    lookup(story.sections, visited).chapter === chapter ||
    (story.chapters.find(({ id }) => id === chapter)?.carries.visited.includes(visited) ?? false)
  );
}

/** The chapter a section belongs to; null in a book without chapters. */
export const chapterOf = (story: Story, section: string): Chapter | null =>
  story.chapters.find(({ id }) => id === story.sections[section]?.chapter) ?? null;

type Carried = Chapter['carries']['stats'][number] | Chapter['carries']['items'][number];

const nameOf = (carried: Carried): string =>
  typeof carried === 'string' ? carried : 'stat' in carried ? carried.stat : carried.item;

/** What is carried of each thing of a list: its steps, or null when it is carried as it is. */
export const carriedIn = (
  list: readonly Carried[],
): ReadonlyMap<string, readonly number[] | null> =>
  new Map(
    list.map((carried) => [nameOf(carried), typeof carried === 'string' ? null : carried.steps]),
  );

/** The highest of the steps that a value reaches, or `least` when it reaches none. */
export const lowered = (value: number, steps: readonly number[] | null, least: number) =>
  steps === null ? value : Math.max(least, ...steps.filter((step) => step <= value));

/** What a stat that starts at `initial` is worth in a chapter that carries it by these steps. */
export const startLowered = (
  { initial, min }: Story['stats'][string],
  steps: readonly number[] | null,
): number => lowered(initial, steps, min);

export const initialStats = (story: Story): Record<string, number> =>
  Object.fromEntries(Object.entries(story.stats).map(([name, stat]) => [name, stat.initial]));

export const firstMoment = (story: Story) => (story.calendar ? { day: 1, slot: 0 } : null);

/**
 * Leaves in a draft only what a chapter carries, the rest being as when a game starts. The places
 * and the ways of the game stay, for the map; so do the dice and what lasts across games.
 */
export function carryInto(story: Story, draft: GameState, { carries }: Chapter): void {
  const stats = carriedIn(carries.stats);
  const items = carriedIn(carries.items);
  draft.stats = Object.fromEntries(
    Object.entries(story.stats).map(([name, { initial, min }]) => {
      const steps = stats.get(name);
      return [name, steps === undefined ? initial : lowered(lookup(draft.stats, name), steps, min)];
    }),
  );
  draft.inventory = Object.fromEntries(
    Object.keys(draft.inventory).flatMap((name) => {
      const steps = items.get(name);
      const kept = steps === undefined ? 0 : lowered(quantityOf(draft.inventory, name), steps, 0);
      return kept > 0 ? [[name, kept]] : [];
    }),
  );
  draft.keywords = draft.keywords.filter((name) => carries.keywords.includes(name));
  draft.variables = Object.fromEntries(
    Object.entries(draft.variables).filter(([name]) => carries.variables.includes(name)),
  );
  if (!carries.calendar) {
    draft.calendar = firstMoment(story);
  }
  // The thresholds of the chapters before work no more, and none leads back.
  delete draft.servedTriggers;
  draft.redirects = [];
}
