/**
 * The books of the app as the page has them: a card for each from the start, the whole of one when
 * it is opened, from the device or else from the network. The engine and all that reads a book are
 * brought then too.
 */
import { BOOKS_CACHE, bookIdOf, download, keepPicture, kept } from './kept';
import type { BooksCache, Fetcher } from './kept';
import { listingOf, type BookCard, type LibraryData } from './library';
import type { Catalogue, Opened } from './listing';

export interface ShelfEnvironment {
  library: LibraryData;
  /** The address of the page: the files of the books are found from it. */
  base: string;
  fetcher: Fetcher;
  /** Null where nothing can be kept. */
  caches: { open: (name: string) => Promise<BooksCache> } | null;
}

/** Opens books by their cards. */
export interface Opener {
  peek: (card: BookCard, waiting: boolean) => Opened | undefined;
  /** A book that waits is not written on the device. */
  open: (card: BookCard, waiting: boolean) => Promise<Opened>;
}

export function createOpener({ base, fetcher, caches }: Omit<ShelfEnvironment, 'library'>): Opener {
  /** By version of a book, and apart those that may not be kept. */
  const nameOf = (card: BookCard, waiting: boolean) => `${waiting ? 'waiting ' : ''}${card.file}`;
  const ready = new Map<string, Opened>();
  const coming = new Map<string, Promise<Opened>>();
  const address = (path: string) => new URL(path, base).href;

  const openCache = async () => {
    try {
      return (await caches?.open(BOOKS_CACHE)) ?? null;
    } catch (error) {
      console.warn('Books cannot be kept here', error);
      return null;
    }
  };

  async function bring(card: BookCard, waiting: boolean): Promise<Opened> {
    const { id } = card;
    const [cache, { bookFromPackage }] = await Promise.all([
      waiting ? null : openCache(),
      import('./package'),
    ]);

    /** A version of the book, from the device or the network: it is read before it is kept. */
    const read = async (url: string) => {
      const stored = cache && (await kept(cache, url));
      const response = stored ?? (await download(url, fetcher));
      const book = bookFromPackage(await response.clone().json(), id);
      return { book, url, unkept: stored ? null : response };
    };

    type Version = Awaited<ReturnType<typeof read>>;

    const keep = async (into: BooksCache, { book, url, unkept }: Version) => {
      if (unkept) {
        await into.put(url, unkept);
      }
      const pictures = [...book.images.values()];
      await Promise.all(pictures.map((path) => keepPicture(into, address(path), fetcher)));
    };
    const allHere = async (into: BooksCache, { book }: Version) => {
      const pictures = [...book.images.values()];
      const found = await Promise.all(pictures.map((path) => kept(into, address(path))));
      return found.every((response) => response !== undefined);
    };

    const current = address(card.file);
    // Listed in the order they were kept: the latest is the one the reader was last given.
    const olderThanCurrent = async () =>
      ((await cache?.keys()) ?? [])
        .map(({ url }) => url)
        .filter((url) => url !== current && bookIdOf(url) === id)
        .reverse();
    /** The latest older version that can be read and, when `whole`, is all on the device. */
    const older = async (whole: boolean): Promise<Version | null> => {
      for (const url of await olderThanCurrent()) {
        const version = await read(url).catch(() => null);
        if (version && (!whole || (cache !== null && (await allHere(cache, version))))) {
          return version;
        }
      }
      return null;
    };

    let found: Version;
    try {
      found = await read(current);
    } catch (error) {
      // A newer app whose version of the book is not here yet: an older one is read, whole if any.
      const fallback = (await older(true)) ?? (await older(false));
      if (!fallback) {
        throw error;
      }
      found = fallback;
    }

    // A new version short of some picture does not take the place of an older one that has all.
    if (cache && found.url === current && !(await allHere(cache, found))) {
      const fallback = await older(true);
      if (fallback) {
        try {
          await keep(cache, found);
          found = { ...found, unkept: null };
        } catch (error) {
          console.warn(`"${id}" is read as it was: its new version is not all here`, error);
          found = fallback;
        }
      }
    }

    const version = found;
    const { book } = version;
    const whole = cache
      ? keep(cache, version).then(
          () => true,
          (error: unknown) => {
            console.warn(`"${id}" is not all kept on this device`, error);
            // Another opening tries again.
            ready.delete(nameOf(card, waiting));
            return false;
          },
        )
      : Promise.resolve(null);
    return { book, kept: whole };
  }

  return {
    peek: (card, waiting) => ready.get(nameOf(card, waiting)),
    open(card, waiting) {
      const name = nameOf(card, waiting);
      const at = ready.get(name);
      if (at) {
        return Promise.resolve(at);
      }
      let pending = coming.get(name);
      if (!pending) {
        pending = bring(card, waiting)
          .then((opened) => {
            ready.set(name, opened);
            return opened;
          })
          .finally(() => coming.delete(name));
        coming.set(name, pending);
      }
      return pending;
    },
  };
}

/** The books of these cards as the app lists and opens them; `waiting` are its administrator's. */
export function catalogueOf(
  { broken, skipped }: LibraryData,
  books: readonly BookCard[],
  waiting: readonly BookCard[],
  opener: Opener,
): Catalogue {
  const cards = new Map<string, { card: BookCard; waits: boolean }>([
    ...books.map((card) => [card.id, { card, waits: false }] as const),
    ...waiting.map((card) => [card.id, { card, waits: true }] as const),
  ]);
  return {
    books: [
      ...books.map(listingOf),
      ...waiting.map((card) => ({ ...listingOf(card), waiting: true })),
    ],
    broken,
    skipped,
    peek(id) {
      const had = cards.get(id);
      return had && opener.peek(had.card, had.waits);
    },
    open(id) {
      const had = cards.get(id);
      return had
        ? opener.open(had.card, had.waits)
        : Promise.reject(new Error(`There is no book "${id}"`));
    },
  };
}

export const createShelf = ({ library, ...environment }: ShelfEnvironment): Catalogue =>
  catalogueOf(library, library.books, [], createOpener(environment));
