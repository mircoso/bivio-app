/**
 * What the app, the moderation page and the server say to each other about the books that are not
 * part of the app, or no longer to be shown. It imports only types, so that Node can run it as it is.
 */
import type { BookCard } from './library';

/**
 * Where the drafts are in a build that has them: the server answers every address under it, and
 * gives a file of a book that waits to its administrator alone. The hosting is told of it in
 * `wrangler.jsonc`.
 */
export const APART = 'new-books/';
/** What the server knows of the books: never given to anyone. */
export const INDEX = `${APART}index.json`;
/** How the books for everyone differ from those the app has. */
export const DIFFERENCES = `${APART}shelf.json`;
/** The books that wait, for the administrator. */
export const AWAITING = `${APART}awaiting.json`;

/**
 * Kept in the browser, by the moderation page, while its session is open: only the administrator's
 * app is to ask for the books that wait. It opens nothing: the server looks at the session.
 */
export const ADMINISTRATOR = 'bivio.administrator';

/** Raised when an older app could not read what a newer server says. */
export const FORMAT = 1;

export interface Differences {
  format: typeof FORMAT;
  /**
   * Books for everyone that an app may not have: the drafts, and those that were one until a version
   * of the app that not all have yet.
   */
  add: BookCard[];
  /** Books withdrawn, that an app may still have. */
  hide: string[];
}

export interface Awaiting {
  format: typeof FORMAT;
  /** Those that are not part of the app. */
  books: BookCard[];
  /** Those withdrawn that are still part of it. */
  held: string[];
  /** When the session ends, in milliseconds. */
  until: number;
}

/** A book as the build tells the server. */
export interface Indexed {
  id: string;
  /** Whether it takes what readers think of it. */
  opinions: boolean;
  card: BookCard;
  /** Of a draft only: whether it passed the checks a published book must. */
  draft?: { ready: boolean };
}

/** A folder that cannot be read as a book: no part of the app or of the site has it. */
export interface Unreadable {
  folder: string;
  /** The id it gives itself, if it says one. */
  id?: string;
  why: string;
}

export interface BookIndex {
  format: typeof FORMAT;
  books: Indexed[];
  /** For who publishes: the server does nothing with them. */
  broken: (Unreadable & { draft: boolean })[];
}

export type BookState = 'public' | 'waiting';
export type BookAction = 'publish' | 'withdraw';

/** A book as the moderation page lists it. */
export interface ManagedBook {
  id: string;
  state: BookState;
  card: BookCard;
  /** Of one that is not part of the app. */
  draft?: { ready: boolean };
  /** When it was last published or withdrawn from the page. */
  changed?: string;
}
