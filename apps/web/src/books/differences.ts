/**
 * How the books shown differ from those the app was built with, shared by the page and by the
 * service worker: what the server says is checked, and put together with the books of the app.
 */
import type { BookCard } from './library';
import { APART, FORMAT, type Awaiting, type Differences } from './shared';

export const NO_DIFFERENCES: Differences = { format: FORMAT, add: [], hide: [] };

const ID = /^[a-z0-9][a-z0-9_-]*$/;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value);

/** As much as the app needs not to fail on it: a card is made by a build of this same app. */
function isCard(value: unknown): value is BookCard {
  if (!isObject(value) || !isObject(value.texts)) {
    return false;
  }
  const { id, baseLanguage, languages, titleKey, coverAddress, file, texts } = value;
  return (
    isId(id) &&
    typeof baseLanguage === 'string' &&
    isObject(texts[baseLanguage]) &&
    typeof titleKey === 'string' &&
    Array.isArray(languages) &&
    languages.every((language) => typeof language === 'string') &&
    // Only files of this same site, at the addresses where the books are.
    [`${APART}${id}/`, `books/${id}.`].some((from) => String(file).startsWith(from)) &&
    (coverAddress === undefined ||
      [`${APART}${id}/`, 'assets/'].some((from) => String(coverAddress).startsWith(from)))
  );
}

/** Null when it is not what the server says, as from a hosting that has no server. */
export function readDifferences(value: unknown): Differences | null {
  if (!isObject(value) || value.format !== FORMAT) {
    return null;
  }
  const { add, hide } = value;
  return Array.isArray(add) && add.every(isCard) && Array.isArray(hide) && hide.every(isId)
    ? { format: FORMAT, add, hide }
    : null;
}

export function readAwaiting(value: unknown): Awaiting | null {
  if (!isObject(value) || value.format !== FORMAT) {
    return null;
  }
  const { books, held, until } = value;
  return Array.isArray(books) &&
    books.every(isCard) &&
    Array.isArray(held) &&
    held.every(isId) &&
    typeof until === 'number'
    ? { format: FORMAT, books, held, until }
    : null;
}

/**
 * The books for everyone. Of one that is both in the app and among those to add, the app has the
 * card that goes with it: what it was told may be from before.
 */
export function withDifferences(
  books: readonly BookCard[],
  { add, hide }: Differences,
): BookCard[] {
  const ids = new Set(books.map(({ id }) => id));
  return [...books.filter(({ id }) => !hide.includes(id)), ...add.filter(({ id }) => !ids.has(id))];
}
