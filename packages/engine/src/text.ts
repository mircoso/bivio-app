/** Text the reader chooses and numbers of the game, and their use inside story texts. */
import type { Story } from './schema';
import type { GameState } from './state';

/** What names a stat in a text, before its name. */
export const STAT_PREFIX = 'stat:';

const PLACEHOLDER = /\{((?:stat:)?[a-z0-9][a-z0-9_-]*)\}/g;
const CONTROL_OR_LINE_BREAK = /[\p{Cc}\p{Zl}\p{Zp}]/u;

/** The answer without surrounding spaces, or null when it cannot be accepted. */
export function readAnswer(value: string, maxLength: number): string | null {
  const text = value.trim();
  const length = [...text].length;
  return length > 0 && length <= maxLength && !CONTROL_OR_LINE_BREAK.test(text) ? text : null;
}

/** The names a locale text asks to have filled in. */
export function placeholderNames(text: string): string[] {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1] as string))];
}

/**
 * What the texts of a book are filled with at a point of a game: the answers of the reader, or the
 * words the book has for one they have not given, and the stats as they are, hidden ones included.
 * `wordsOf` gives the text of a key in the language being read.
 */
export function textValues(
  story: Story,
  { variables, stats }: Pick<GameState, 'variables' | 'stats'>,
  wordsOf: (key: string) => string,
): Record<string, string> {
  return Object.fromEntries([
    ...Object.entries(story.variables).flatMap(([name, { fallbackKey }]) =>
      fallbackKey === undefined ? [] : [[name, wordsOf(fallbackKey)]],
    ),
    ...Object.entries(variables),
    ...Object.entries(stats).map(([name, value]) => [`${STAT_PREFIX}${name}`, String(value)]),
  ]) as Record<string, string>;
}

/**
 * Replaces each `{name}` of a locale text with the value of that name, in a single pass: a value is
 * never read as a placeholder itself. Other braces are left as they are. See `textValues`.
 */
export function fillPlaceholders(text: string, values: Readonly<Record<string, string>>): string {
  return text.replace(PLACEHOLDER, (match, name: string) =>
    Object.hasOwn(values, name) ? (values[name] ?? match) : match,
  );
}
