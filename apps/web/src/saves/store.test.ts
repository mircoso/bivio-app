import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { openIndexedDbStore } from './indexeddb';
import { memoryStore, type SavedBook, type SaveStore } from './store';

const nothing: SavedBook = { game: null, memory: null, savedAt: null, slots: {} };
const saved = (book: Partial<SavedBook>): SavedBook => ({ ...nothing, ...book });

const kinds: [string, () => Promise<SaveStore>][] = [
  ['in memory', async () => memoryStore()],
  ['in IndexedDB', () => openIndexedDbStore(new IDBFactory())],
];

describe.each(kinds)('a save store %s', (_label, open) => {
  it('has nothing for a book never played', async () => {
    const store = await open();

    expect(await store.read('one')).toEqual(nothing);
  });

  it('keeps the game and the memory of each book apart', async () => {
    const store = await open();
    await store.write('one', { game: 'game 1', memory: 'memory 1' });
    await store.write('two', { game: 'game 2' });

    expect(await store.read('one')).toEqual(saved({ game: 'game 1', memory: 'memory 1' }));
    expect(await store.read('two')).toEqual(saved({ game: 'game 2' }));
  });

  it('applies writes in the order asked, without waiting for each one', async () => {
    const store = await open();
    const writes = ['1', '2', '3'].map((game) => store.write('one', { game }));

    expect((await store.read('one')).game).toBe('3');
    await Promise.all(writes);
  });

  it('can write from what is stored, with nothing written in between', async () => {
    const store = await open();
    const add = (letter: string) =>
      store.write('one', (stored) => ({ memory: (stored.memory ?? '') + letter }));

    await Promise.all([add('a'), add('b'), add('c')]);

    expect(await store.read('one')).toEqual(saved({ memory: 'abc' }));
  });

  it('writes nothing when what to write cannot be worked out', async () => {
    const store = await open();
    await store.write('one', { game: 'game' });

    const failed = store.write('one', () => {
      throw new Error('cannot');
    });

    await expect(failed).rejects.toThrow('cannot');
    expect(await store.read('one')).toEqual(saved({ game: 'game' }));
  });

  it('changes only what it is given, and removes what is given as null', async () => {
    const store = await open();
    await store.write('one', { game: 'game', memory: 'memory' });
    await store.write('one', { memory: 'newer' });
    expect(await store.read('one')).toEqual(saved({ game: 'game', memory: 'newer' }));

    await store.write('one', { game: null });
    expect(await store.read('one')).toEqual(saved({ memory: 'newer' }));
  });

  it('keeps the time of the game and the saves of the reader, each by its own id', async () => {
    const store = await open();
    await store.write('one', { savedAt: '2026-01-02T03:04:05.000Z', slots: { a: 'A', b: 'B' } });
    await store.write('one', { slots: { c: 'C' } });
    await store.write('one', { slots: { a: null, b: 'B2' } });

    expect(await store.read('one')).toEqual(
      saved({ savedAt: '2026-01-02T03:04:05.000Z', slots: { b: 'B2', c: 'C' } }),
    );
    expect(await store.read('two')).toEqual(nothing);
  });

  it('works out a write from the saves too, and leaves the others alone', async () => {
    const store = await open();
    await store.write('one', { slots: { a: 'A' } });

    await store.write('one', (stored) => ({ slots: { b: `${stored.slots.a}B` } }));

    expect((await store.read('one')).slots).toEqual({ a: 'A', b: 'AB' });
  });
});

describe('the IndexedDB store', () => {
  it('keeps what it wrote for the next time it is opened', async () => {
    const factory = new IDBFactory();
    await (await openIndexedDbStore(factory)).write('one', { game: 'game' });

    expect(await (await openIndexedDbStore(factory)).read('one')).toEqual(saved({ game: 'game' }));
  });

  it('joins the writes of two windows, each seeing what the other wrote', async () => {
    const factory = new IDBFactory();
    const windows = [await openIndexedDbStore(factory), await openIndexedDbStore(factory)];

    await Promise.all(
      windows.map((store, i) =>
        store.write('one', (stored) => ({ memory: `${stored.memory ?? ''}${i}` })),
      ),
    );

    expect((await windows[0]?.read('one'))?.memory).toBe('01');
  });

  it.each(['given', 'worked out'])(
    'fails a write %s that is undone when it is committed',
    async (how) => {
      const factory = new IDBFactory();
      const store = await openIndexedDbStore(factory);
      // The browser can still give up after every request has succeeded: no room, for example.
      const put = IDBObjectStore.prototype.put;
      vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
        this: IDBObjectStore,
        ...args
      ) {
        const request = put.apply(this, args);
        request.addEventListener('success', () => this.transaction.abort());
        return request;
      });
      const changes = { game: 'game' };

      await expect(
        store.write('one', how === 'given' ? changes : () => changes),
      ).rejects.toBeDefined();
      vi.restoreAllMocks();
      expect((await store.read('one')).game).toBeNull();
    },
  );

  it('steps aside when a newer version of the app needs to change the database', async () => {
    const factory = new IDBFactory();
    await openIndexedDbStore(factory);

    const upgraded = new Promise((resolve, reject) => {
      const request = factory.open('bivio', 3);
      request.onsuccess = resolve;
      request.onblocked = () => reject(new Error('The old page is in the way'));
    });

    await expect(upgraded).resolves.toBeDefined();
  });

  it('refuses to open a database made by a newer version of the app', async () => {
    const factory = new IDBFactory();
    await new Promise((resolve) => {
      factory.open('bivio', 99).onsuccess = resolve;
    });

    await expect(openIndexedDbStore(factory)).rejects.toThrow();
  });
});

/** The database as the first published version of the app made it, with what it kept there. */
function published(factory: IDBFactory, records: Record<string, Record<string, unknown>>) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open('bivio', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('game');
      request.result.createObjectStore('memory');
    };
    request.onsuccess = () => {
      const database = request.result;
      // What that version does when a newer one needs the database.
      database.onversionchange = () => database.close();
      const transaction = database.transaction(['game', 'memory'], 'readwrite');
      for (const [name, books] of Object.entries(records)) {
        for (const [book, text] of Object.entries(books)) {
          transaction.objectStore(name).put(text, book);
        }
      }
      transaction.oncomplete = () => resolve(database);
    };
    request.onerror = () => reject(request.error);
  });
}

describe('the database of the first published version', () => {
  it('is brought up to date with its games and memories as they were', async () => {
    const factory = new IDBFactory();
    await published(factory, { game: { one: 'game' }, memory: { one: 'memory', two: 'other' } });

    const store = await openIndexedDbStore(factory);

    expect(await store.read('one')).toEqual(saved({ game: 'game', memory: 'memory' }));
    expect(await store.read('two')).toEqual(saved({ memory: 'other' }));
    await store.write('one', { slots: { a: 'A' }, savedAt: 'now' });
    expect((await store.read('one')).slots).toEqual({ a: 'A' });
  });
});

describe('a database made newer by a newer app', () => {
  const upgrade = (factory: IDBFactory) =>
    new Promise<void>((resolve, reject) => {
      const request = factory.open('bivio', 3);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
      request.onerror = () => reject(request.error);
    });

  it('tells the page that had it open that it is out of date', async () => {
    const factory = new IDBFactory();
    const onOutdated = vi.fn();
    await openIndexedDbStore(factory, { onOutdated });

    await upgrade(factory);

    expect(onOutdated).toHaveBeenCalledTimes(1);
  });

  it('cannot be opened by an older page, which can tell why', async () => {
    const factory = new IDBFactory();
    await upgrade(factory);

    await expect(openIndexedDbStore(factory)).rejects.toHaveProperty('name', 'VersionError');
  });
});
