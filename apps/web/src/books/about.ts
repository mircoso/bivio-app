/**
 * What a book says of itself: its genres, the age it is for, how it asks to be shown and how long a
 * reading lasts. The file of a book keeps them apart from the story, so that an app installed
 * before they existed, which refuses a story with a key it does not know, can still read it.
 *
 * Imports nothing that runs: the configuration of the build reads this file too.
 */
import type { Story } from '@bivio/engine';

export const ABOUT_KEYS = [
  'genres',
  'audience',
  'layout',
  'letters',
  'sounds',
  'readingMinutes',
] as const satisfies readonly (keyof Story)[];

export type About = Partial<Pick<Story, (typeof ABOUT_KEYS)[number]>>;

/** Those a story or a card has. */
export const aboutOf = (source: object): About =>
  Object.fromEntries(
    ABOUT_KEYS.flatMap((key) => {
      const value = (source as Record<string, unknown>)[key];
      return value === undefined ? [] : [[key, value]];
    }),
  );
