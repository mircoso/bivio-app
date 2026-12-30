/**
 * The books kept on the device for reading with no network, shared by the page and by the service
 * worker. A book is its file and the pictures the file names, each at an address made from its
 * content: a version of a book is never mixed with another, and two can be there at once.
 */

export const BOOKS_CACHE = 'bivio-books';
/** Written once an app that keeps books one by one has looked after those of this device. */
const CARRIED = 'books/.carried';

const BOOK_FILE = /\/books\/([a-z0-9][a-z0-9_-]*)\.[\w-]+\.json$/;

/** What is used of a `Cache`. */
export interface BooksCache {
  match: (url: string, options?: CacheQueryOptions) => Promise<Response | undefined>;
  put: (url: string, response: Response) => Promise<void>;
  delete: (url: string) => Promise<boolean>;
  keys: () => Promise<readonly { url: string }[]>;
}

export type Fetcher = (url: string) => Promise<Response>;

/** The book a file is of, or null when it is not the file of one. */
export const bookIdOf = (url: string): string | null => BOOK_FILE.exec(url)?.[1] ?? null;

export const kept = (cache: BooksCache, url: string) => cache.match(url, { ignoreVary: true });

/** From the server, or an error: a "not found" page is never taken for what was asked. */
export async function download(url: string, fetcher: Fetcher): Promise<Response> {
  const response = await fetcher(url);
  if (!response.ok) {
    throw new Error(`${url} cannot be had: ${response.status}`);
  }
  return response;
}

const isPicture = (response: Response) =>
  response.headers.get('content-type')?.startsWith('image/') ?? false;

export async function keepPicture(cache: BooksCache, url: string, fetcher: Fetcher): Promise<void> {
  if (await kept(cache, url)) {
    return;
  }
  const response = await download(url, fetcher);
  if (!isPicture(response)) {
    throw new Error(`${url} is not a picture`);
  }
  await cache.put(url, response);
}

/** The pictures named by the content of a book file; throws when it is not one. */
function picturesIn(content: unknown, base: string): string[] {
  const { pictures } = content as { pictures?: unknown };
  if (typeof pictures !== 'object' || pictures === null) {
    throw new Error('Not the file of a book');
  }
  return Object.values(pictures).map((address) => new URL(String(address), base).href);
}

export async function keepBook(
  cache: BooksCache,
  file: string,
  fetcher: Fetcher,
  base: string,
): Promise<void> {
  const url = new URL(file, base).href;
  const stored = await kept(cache, url);
  const response = stored ?? (await download(url, fetcher));
  const pictures = picturesIn(await response.clone().json(), base);
  if (!stored) {
    await cache.put(url, response);
  }
  await Promise.all(pictures.map((picture) => keepPicture(cache, picture, fetcher)));
}

export const isCarried = async (cache: BooksCache, base: string) =>
  (await kept(cache, new URL(CARRIED, base).href)) !== undefined;

export interface Carrying {
  /** The address of the app. */
  base: string;
  fetcher: Fetcher;
  /**
   * The app before this one kept every book: all of them have to be brought, or it stays in
   * charge. Otherwise only those kept are brought, as far as the network allows.
   */
  everything: boolean;
}

/** Brings the versions of the books of a new app, beside those of the one in charge. */
export async function carry(
  cache: BooksCache,
  books: Readonly<Record<string, string>>,
  { base, fetcher, everything }: Carrying,
): Promise<void> {
  const known = everything
    ? Object.keys(books)
    : [...new Set((await cache.keys()).map(({ url }) => bookIdOf(url)))];
  const work = known.flatMap((id) => {
    const file = id !== null && Object.hasOwn(books, id) ? books[id] : undefined;
    return file === undefined ? [] : [keepBook(cache, file, fetcher, base)];
  });
  await (everything ? Promise.all(work) : Promise.allSettled(work));
  await cache.put(new URL(CARRIED, base).href, new Response(''));
}

/** A book file kept and the pictures it names; null when it is not kept or cannot be read. */
async function filesOf(cache: BooksCache, url: string, base: string): Promise<string[] | null> {
  const stored = await kept(cache, url);
  try {
    return stored ? [url, ...picturesIn(await stored.json(), base)] : null;
  } catch {
    return null;
  }
}

/**
 * Once an app is in charge, drops what it no longer reads: the older versions of each book whose
 * version of now is all there, and the books it no longer has. A version still missing something
 * leaves the older ones, which are read in its place.
 */
export async function dropStale(
  cache: BooksCache,
  books: Readonly<Record<string, string>>,
  base: string,
): Promise<void> {
  const all = (await cache.keys()).map(({ url }) => url);
  const there = new Set(all);
  const needed = new Set([new URL(CARRIED, base).href]);
  for (const id of new Set(all.map(bookIdOf))) {
    const file = id !== null && Object.hasOwn(books, id) ? books[id] : undefined;
    if (file === undefined) {
      continue;
    }
    const current = await filesOf(cache, new URL(file, base).href, base);
    const whole = current !== null && current.every((url) => there.has(url));
    const versions = whole ? [] : all.filter((url) => bookIdOf(url) === id);
    const older = await Promise.all(versions.map((url) => filesOf(cache, url, base)));
    [...(current ?? []), ...older.flatMap((files) => files ?? [])].forEach((url) =>
      needed.add(url),
    );
  }
  await Promise.all(all.filter((url) => !needed.has(url)).map((url) => cache.delete(url)));
}
