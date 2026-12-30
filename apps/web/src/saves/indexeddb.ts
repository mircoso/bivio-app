/** The save store of the browser. */
import { changedSlots, type Changes, type SavedBook, type SaveStore } from './store';

const DATABASE = 'bivio';
/**
 * 1: the game and the memory of each book. 2: when the game was written, and the saves the reader
 * makes. A newer version only adds: what an older one wrote is never rewritten here.
 */
const DATABASE_VERSION = 2;
/** One record for each book in each of these. */
const STORES = [
  'game',
  'memory',
  'savedAt',
  'slots',
] as const satisfies readonly (keyof SavedBook)[];

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const finished = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });

/** Answered in the order of `STORES`. */
const requestBook = (transaction: IDBTransaction, storyId: string) =>
  STORES.map((name): IDBRequest<unknown> => transaction.objectStore(name).get(storyId));

// Something else than a text is not nothing: an empty one is read, and refused, as damaged.
const asText = (value: unknown) => (typeof value === 'string' ? value : '');
const orNull = (value: unknown) => (value === undefined ? null : asText(value));

function slotsOf(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null) {
    return {};
  }
  return Object.fromEntries(Object.entries(value).map(([id, text]) => [id, asText(text)]));
}

function savedBook([game, memory, savedAt, slots]: IDBRequest<unknown>[]): SavedBook {
  return {
    game: orNull(game?.result),
    memory: orNull(memory?.result),
    savedAt: orNull(savedAt?.result),
    slots: slotsOf(slots?.result),
  };
}

/** `slots` is the whole record of the saves after the change, when they change. */
function apply(
  transaction: IDBTransaction,
  storyId: string,
  changes: Changes,
  slots: Record<string, string> | undefined,
): void {
  for (const name of STORES) {
    const value = name === 'slots' ? slots : changes[name];
    if (value === null) {
      transaction.objectStore(name).delete(storyId);
    } else if (value !== undefined) {
      transaction.objectStore(name).put(value, storyId);
    }
  }
}

export interface StoreOptions {
  /** A newer page has changed the database: this one can no longer use it and must be reloaded. */
  onOutdated?: () => void;
}

/** Rejects with a `VersionError` when a newer version of the app has already changed the database. */
export async function openIndexedDbStore(
  factory: IDBFactory,
  { onOutdated }: StoreOptions = {},
): Promise<SaveStore> {
  const request = factory.open(DATABASE, DATABASE_VERSION);
  // From whatever version is there: each store is added once, and none is touched again.
  request.onupgradeneeded = () => {
    STORES.filter((name) => !request.result.objectStoreNames.contains(name)).forEach((name) =>
      request.result.createObjectStore(name),
    );
  };
  const database = await done(request);
  // A newer page wants to upgrade: let it, this one will have to be reloaded.
  database.onversionchange = () => {
    database.close();
    onOutdated?.();
  };

  return {
    async read(storyId) {
      const requests = requestBook(database.transaction(STORES, 'readonly'), storyId);
      await Promise.all(requests.map(done));
      return savedBook(requests);
    },
    async write(storyId, changes) {
      // A read and write transaction: others wait until it is over, in this window and in others.
      const transaction = database.transaction(STORES, 'readwrite');
      const committed = finished(transaction);
      let failure: unknown;
      // What is stored is needed to work out the changes, or to change some of the saves.
      if (typeof changes === 'function' || changes.slots) {
        const requests = requestBook(transaction, storyId);
        // Requests answer in the order they were made: at the last one, all have.
        (requests.at(-1) as IDBRequest).onsuccess = () => {
          try {
            const stored = savedBook(requests);
            const written = typeof changes === 'function' ? changes(stored) : changes;
            const slots = written.slots && changedSlots(stored.slots, written.slots);
            apply(transaction, storyId, written, slots);
          } catch (error) {
            failure = error;
            transaction.abort();
          }
        };
      } else {
        apply(transaction, storyId, changes, undefined);
      }
      await committed.catch((error: unknown) => {
        throw failure ?? error;
      });
    },
  };
}
