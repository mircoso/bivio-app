/**
 * What a build writes about the books: a card for each, which is part of the app, and a file with
 * the whole of it, named after its content, which is brought when the book is opened.
 */
import type { Locale, Picture } from '@bivio/engine';
import { aboutOf, type About } from './about';
import type { Listing } from './listing';

export interface BookCard extends About {
  id: string;
  baseLanguage: string;
  languages: string[];
  titleKey: string;
  descriptionKey?: string;
  cover?: Picture;
  coverAddress?: string;
  /** The texts of the card, by language. */
  texts: Record<string, Locale>;
  /** The address of the whole book. */
  file: string;
}

export interface LibraryData {
  books: BookCard[];
  broken: string[];
  skipped: string[];
}

/** The content of the file of a book, as written: it is checked when the book is read. */
export interface BookPackage {
  /** Without what `about` and `plan` hold, and with what the book needs: see `needs.ts`. */
  story: unknown;
  about?: unknown;
  /** What was taken from the map of the story: see `plan.ts`. */
  plan?: unknown;
  locales: Record<string, unknown>;
  /** The address of each picture, by the path the story declares it with. */
  pictures: Record<string, string>;
}

/** The files of the books by id. */
export const filesOf = (books: readonly BookCard[]): Record<string, string> =>
  Object.fromEntries(books.map((card) => [card.id, card.file]));

export function listingOf(card: BookCard): Listing {
  const { id, baseLanguage, titleKey, descriptionKey, cover, coverAddress, languages } = card;
  return {
    id,
    story: {
      baseLanguage,
      titleKey,
      ...(descriptionKey !== undefined && { descriptionKey }),
      ...(cover && { cover }),
      ...aboutOf(card),
    },
    locales: new Map(Object.entries(card.texts)),
    languages,
    images: new Map(cover && coverAddress !== undefined ? [[cover.src, coverAddress]] : []),
  };
}
