/**
 * What a book needs of the app beyond its format. A story with a field an app does not know is
 * refused, and the reader is asked to update; what is new inside a text would be shown as it is
 * written instead. So the build writes such a need in the file of the book, as a field of the story:
 * an app that has what is needed takes it away, any other refuses the book. Who writes a book never
 * says it.
 *
 * Imports nothing that runs: the configuration of the build reads this file too.
 */

/** `{stat:name}` in a text stands for a number of the game. */
const STATS_IN_TEXTS = 'stats-in-texts';
const MET: readonly unknown[] = [STATS_IN_TEXTS];

/** The story as the file of a book writes it: as it is, unless its texts need something. */
export function withNeeds(story: unknown, locales: unknown): unknown {
  return JSON.stringify(locales).includes('{stat:')
    ? { ...(story as object), needs: [STATS_IN_TEXTS] }
    : story;
}

/** The story without the needs this app meets; one it does not know stays, to be refused. */
export function withoutNeeds(story: unknown): unknown {
  const { needs, ...rest } = story as { needs?: unknown };
  return Array.isArray(needs) && needs.every((need) => MET.includes(need)) ? rest : story;
}
