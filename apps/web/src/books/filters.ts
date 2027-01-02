/**
 * Finding a book: what can be filtered, which books a filter keeps, and the address that says it.
 * Which genres and ages are offered comes from the books there are.
 */
import { GENRES, type Genre } from '@bivio/engine';
import { ADULT } from './audience';
import type { Listing } from './listing';

export interface Filter {
  genre: string | null;
  /** The lower end of a band of ages. */
  age: number | null;
}

export const NO_FILTER: Filter = { genre: null, age: null };

/** A band of ages of readers, both ends included; the last one, for adults, has no upper end. */
export interface Band {
  from: number;
  to: number | null;
}

/** The bands of the app. They cover every age a book may declare, from 3 to 18. */
const BANDS: readonly Band[] = [
  { from: 3, to: 5 },
  { from: 6, to: 8 },
  { from: 9, to: 11 },
  { from: 12, to: 13 },
  { from: 14, to: ADULT - 1 },
  { from: ADULT, to: null },
];

/** A book is in the band its recommended age falls in. */
const inBand = ({ story }: Filtered, { from, to }: Band) => {
  const age = story.audience?.minAge;
  return age !== undefined && age >= from && (to === null || age <= to);
};

type Filtered = Pick<Listing, 'id'> & { story: Pick<Listing['story'], 'genres' | 'audience'> };

/** The bands that hold some of the books. */
export function ageBands(books: readonly Filtered[]): Band[] {
  return BANDS.filter((band) => books.some((book) => inBand(book, band)));
}

export function matching<T extends Filtered>(books: readonly T[], { genre, age }: Filter): T[] {
  const band = BANDS.find(({ from }) => from === age);
  return books.filter(
    (book) =>
      (genre === null || (book.story.genres ?? []).includes(genre as Genre)) &&
      (age === null || (band !== undefined && inBand(book, band))),
  );
}

/** The choices of each filter; none for a filter that could not change what is shown. */
export function filtersOffered(books: readonly Filtered[]): { genres: Genre[]; ages: Band[] } {
  const narrows = (filter: Filter) => matching(books, filter).length < books.length;
  const genres = GENRES.filter((genre) => books.some((book) => book.story.genres?.includes(genre)));
  const ages = ageBands(books);
  return {
    genres: genres.some((genre) => narrows({ genre, age: null })) ? genres : [],
    ages: ages.some(({ from }) => narrows({ genre: null, age: from })) ? ages : [],
  };
}

/** The filter without what no choice offers. */
export function offered(books: readonly Filtered[], { genre, age }: Filter): Filter {
  const { genres, ages } = filtersOffered(books);
  return {
    genre: genres.some((one) => one === genre) ? genre : null,
    age: ages.some(({ from }) => from === age) ? age : null,
  };
}

export function filterAddress({ genre, age }: Filter): string {
  const query = new URLSearchParams();
  if (genre !== null) {
    query.set('genre', genre);
  }
  if (age !== null) {
    query.set('age', String(age));
  }
  const text = query.toString();
  return text ? `#/?${text}` : '#/';
}

export function readFilter(address: string): Filter {
  const at = address.indexOf('?');
  const query = new URLSearchParams(at < 0 ? '' : address.slice(at + 1));
  const age = Number(query.get('age') ?? Number.NaN);
  return {
    genre: query.get('genre') || null,
    age: Number.isInteger(age) && age > 0 ? age : null,
  };
}
