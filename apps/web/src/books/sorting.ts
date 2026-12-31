/** The orders the reader can give the books of the library. */
import { bookText, type Listing } from './listing';

export const SORTS = ['recommended', 'title', 'age', 'time', 'newest'] as const;
export type Sort = (typeof SORTS)[number];

export const isSort = (value: unknown): value is Sort => SORTS.includes(value as Sort);

/** The articles a title is not sorted by, by the language it is written in. */
const ARTICLES: Readonly<Record<string, RegExp>> = {
  it: /^(?:(?:il|lo|la|i|gli|le|un|uno|una)\s+|(?:l|un)['’]\s*)(?=\S)/iu,
  en: /^(?:the|a|an)\s+(?=\S)/iu,
};

/** A title as it is sorted: from its first letter or digit, and past its article. */
function sortedAs(title: string, language: string): string {
  const bare = title.replace(/^[^\p{L}\p{N}]+/u, '');
  return bare.replace(ARTICLES[language.split('-')[0] as string] ?? '', '');
}

/** Lowest first; what a book does not say comes after what the others say. */
const byNumber = (one: number | undefined, other: number | undefined) =>
  one === other ? 0 : (one ?? Infinity) - (other ?? Infinity);

/** Days written as `2026-12-31`: the latest first, and none last. */
const latestFirst = (one = '', other = '') => (one === other ? 0 : one < other ? 1 : -1);

/** The books in the order asked for, in the language of the reader; those given are left alone. */
export function sorted<T extends Listing>(books: readonly T[], sort: Sort, language: string): T[] {
  const collator = new Intl.Collator(language, { numeric: true, sensitivity: 'base' });
  const titles = new Map(
    books.map((book) => {
      const text = bookText(book, language);
      return [book, sortedAs(text(book.story.titleKey), text.language)];
    }),
  );
  const byTitle = (one: T, other: T) =>
    collator.compare(titles.get(one) as string, titles.get(other) as string);
  /** The order of the author, which settles every tie. */
  const recommended = (one: T, other: T) =>
    byNumber(one.story.order, other.story.order) || byTitle(one, other);
  const first: Record<Sort, (one: T, other: T) => number> = {
    recommended: () => 0,
    title: byTitle,
    age: (one, other) => byNumber(one.story.audience?.minAge, other.story.audience?.minAge),
    time: (one, other) => byNumber(one.story.readingMinutes, other.story.readingMinutes),
    newest: (one, other) => latestFirst(one.story.published, other.story.published),
  };
  return [...books].sort((one, other) => first[sort](one, other) || recommended(one, other));
}
