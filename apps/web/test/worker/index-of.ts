/** The list of the books as a build writes it for the server. */
import type { BookCard } from '../../src/books/library';
import { FORMAT, type BookIndex, type Indexed } from '../../src/books/shared';

/** The card of an invented book, by default a draft. */
export const cardOf = (id: string, draft = true): BookCard => ({
  id,
  baseLanguage: 'en',
  languages: ['en'],
  titleKey: 'title',
  texts: { en: { title: `The title of ${id}` } },
  coverAddress: draft ? `new-books/${id}/cover/C0ver.svg` : `assets/covers/${id}.svg`,
  file: draft ? `new-books/${id}/B00k.json` : `books/${id}.B00k.json`,
});

export const draftOf = (id: string, ready = true): Indexed => ({
  id,
  opinions: true,
  card: cardOf(id),
  draft: { ready },
});

/** `stories` by id: whether each takes opinions. */
export const indexOf = (
  stories: Readonly<Record<string, boolean>>,
  ...drafts: Indexed[]
): BookIndex => ({
  format: FORMAT,
  books: [
    ...Object.entries(stories).map(([id, opinions]) => ({
      id,
      opinions,
      card: cardOf(id, false),
    })),
    ...drafts,
  ],
  broken: [],
});
