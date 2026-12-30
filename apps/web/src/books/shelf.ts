/**
 * The books of the app as the page has them: a card for each from the start, the whole of one when
 * it is opened, from the device or else from the network. The engine and all that reads a book are
 * brought then too.
 */
import { BOOKS_CACHE, bookIdOf, download, keepPicture, kept } from './kept';
import type { BooksCache, Fetcher } from './kept';
import { listingOf, type LibraryData } from './library';
import type { Catalogue, Opened } from './listing';

export interface ShelfEnvironment {
  library: LibraryData;
  /** The address of the page: the files of the books are found from it. */
  base: string;
  fetcher: Fetcher;
  /** Null where nothing can be kept. */
  caches: { open: (name: string) => Promise<BooksCache> } | null;
}

export function createShelf({ library, base, fetcher, caches }: ShelfEnvironment): Catalogue {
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

  async function bring(id: string): Promise<Opened> {
    const card = library.books.find((one) => one.id === id);
    if (!card) {
      throw new Error(`There is no book "${id}"`);
    }
    const [cache, { bookFromPackage }] = await Promise.all([openCache(), import('./package')]);

    /** A version of the book, from the device or the network: it is read before it is kept. */
    const read = async (url: string) => {
      const stored = cache && (await kept(cache, url));
      const response = stored ?? (await download(url, fetcher));
      const book = bookFromPackage(await response.clone().json(), id);
      return { book, url, unkept: stored ? null : response };
    };

    const current = address(card.file);
    let found: Awaited<ReturnType<typeof read>> | null = null;
    try {
      found = await read(current);
    } catch (error) {
      // A newer app whose version of the book is not here yet: an older one is read, whole.
      // Listed in the order they were kept: the latest is the one the reader was last given.
      const older = ((await cache?.keys()) ?? [])
        .map(({ url }) => url)
        .filter((url) => url !== current && bookIdOf(url) === id)
        .reverse();
      for (const url of older) {
        found = await read(url).catch(() => null);
        if (found) {
          break;
        }
      }
      if (!found) {
        throw error;
      }
    }

    const { book, url, unkept } = found;
    const keep = async (into: BooksCache) => {
      if (unkept) {
        await into.put(url, unkept);
      }
      const pictures = [...book.images.values()];
      await Promise.all(pictures.map((path) => keepPicture(into, address(path), fetcher)));
    };
    const whole = cache
      ? keep(cache).then(
          () => true,
          (error: unknown) => {
            console.warn(`"${id}" is not all kept on this device`, error);
            // Another opening tries again.
            ready.delete(id);
            return false;
          },
        )
      : Promise.resolve(null);
    return { book, kept: whole };
  }

  return {
    books: library.books.map(listingOf),
    broken: library.broken,
    skipped: library.skipped,
    peek: (id) => ready.get(id),
    open(id) {
      const at = ready.get(id);
      if (at) {
        return Promise.resolve(at);
      }
      let pending = coming.get(id);
      if (!pending) {
        pending = bring(id)
          .then((opened) => {
            ready.set(id, opened);
            return opened;
          })
          .finally(() => coming.delete(id));
        coming.set(id, pending);
      }
      return pending;
    },
  };
}
