/**
 * The books as they are now. The app shows those it was built with, changed by what it was last told,
 * and asks the server only what is different: with no answer it goes on as it is. What is different
 * for everyone is remembered on the device; the books that wait, which only their administrator is
 * told of, are never written anywhere.
 */
import { NO_DIFFERENCES, readAwaiting, readDifferences, withDifferences } from './differences';
import { BOOKS_CACHE, forget, keepPicture, remember, type Fetcher } from './kept';
import type { Catalogue } from './listing';
import { ADMINISTRATOR, AWAITING, DIFFERENCES, type Awaiting, type Differences } from './shared';
import { catalogueOf, createOpener, type ShelfEnvironment } from './shelf';

const REMEMBERED = 'bivio.differences';

export interface LiveEnvironment extends ShelfEnvironment {
  /** Asks what is different: not to be waited for as long as a book. */
  ask: Fetcher;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  now?: () => number;
}

export interface LiveShelf {
  subscribe: (listener: () => void) => () => void;
  /** What to show. */
  snapshot: () => Catalogue;
  /** Whether the server has answered, or cannot: until then a book not found may still come. */
  settled: () => boolean;
  /** Asks what is different now. Never rejects. */
  refresh: () => Promise<void>;
  /** The reader is using what is shown: it is not to change under their hands. */
  touched: () => void;
  /** The reader is somewhere else, or is coming back: what has changed can be shown. */
  moved: () => void;
}

export function createLiveShelf(environment: LiveEnvironment): LiveShelf {
  const { library, base, ask, storage, caches, fetcher, now = Date.now } = environment;
  const opener = createOpener(environment);
  const listeners = new Set<() => void>();
  const address = (path: string) => new URL(path, base).href;

  const stored = <T>(what: () => T): T | null => {
    try {
      return what();
    } catch {
      // Not allowed, full, or not what was written: as if nothing were there.
      return null;
    }
  };
  const isAdministrator = () => stored(() => storage?.getItem(ADMINISTRATOR)) != null;

  let differences: Differences =
    stored(() => readDifferences(JSON.parse(storage?.getItem(REMEMBERED) ?? 'null'))) ??
    NO_DIFFERENCES;
  let awaiting: Awaiting | null = null;
  let ending: ReturnType<typeof setTimeout> | undefined;
  let settled = false;
  let inUse = false;
  let turn = 0;

  const make = () => {
    const held = new Set(awaiting?.held);
    const everyone = withDifferences(library.books, differences).filter(({ id }) => !held.has(id));
    const ids = new Set(everyone.map(({ id }) => id));
    const waiting = [
      ...library.books.filter(({ id }) => held.has(id)),
      ...(awaiting?.books ?? []).filter(({ id }) => !ids.has(id)),
    ];
    return {
      waiting: waiting.map(({ id }) => id),
      ids: new Set([...ids, ...waiting.map(({ id }) => id)]),
      // To know whether anything has changed: a list made anew is drawn anew.
      mark: JSON.stringify([everyone, waiting]),
      catalogue: catalogueOf(library, everyone, waiting, opener),
    };
  };
  let shown = make();

  const tell = () => listeners.forEach((listener) => listener());

  /** Puts in order what is kept on the device: nothing that is read depends on it. */
  async function tidy(): Promise<void> {
    try {
      const cache = await caches?.open(BOOKS_CACHE);
      // What has changed and is not shown yet may be about the book being read.
      if (!cache || make().mark !== shown.mark) {
        return;
      }
      await remember(cache, differences, base);
      await forget(cache, differences, base);
      await Promise.allSettled(
        differences.add.map(
          ({ coverAddress }) =>
            coverAddress !== undefined && keepPicture(cache, address(coverAddress), fetcher),
        ),
      );
    } catch (error) {
      console.warn('The books kept here are left as they were', error);
    }
  }

  function show(): void {
    const next = make();
    if (next.mark === shown.mark) {
      return;
    }
    // A book that waits is not left in sight of who is no longer its administrator.
    const taken = shown.waiting.some((id) => !next.ids.has(id));
    if (inUse && !taken) {
      return;
    }
    shown = next;
    tell();
    void tidy();
  }

  function wait(next: Awaiting | null): void {
    clearTimeout(ending);
    awaiting = next;
    if (next) {
      ending = setTimeout(() => {
        wait(null);
        show();
      }, next.until - now());
    }
  }

  const json = async (path: string) => {
    const response = await ask(address(path));
    return {
      status: response.status,
      body: response.ok ? ((await response.json()) as unknown) : null,
    };
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => shown.catalogue,
    settled: () => settled,
    async refresh() {
      const mine = (turn += 1);
      if (awaiting && (!isAdministrator() || awaiting.until <= now())) {
        wait(null);
        show();
      }
      const [everyone, own] = await Promise.all([
        json(DIFFERENCES).catch(() => null),
        isAdministrator() ? json(AWAITING).catch(() => null) : null,
      ]);
      // A later question has the later answer.
      if (mine !== turn) {
        return;
      }
      const had = readDifferences(everyone?.body);
      if (had) {
        differences = had;
        stored(() => storage?.setItem(REMEMBERED, JSON.stringify(had)));
      }
      if (own?.status === 404) {
        // The session is over, here as in the other windows.
        stored(() => storage?.removeItem(ADMINISTRATOR));
        wait(null);
      } else if (own && isAdministrator()) {
        wait(readAwaiting(own.body) ?? awaiting);
      }
      show();
      if (!settled) {
        settled = true;
        tell();
        void tidy();
      }
    },
    touched() {
      inUse = true;
    },
    moved() {
      inUse = false;
      show();
    },
  };
}
