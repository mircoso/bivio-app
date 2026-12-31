/** The books as they are now: what the app shows at once, and what the server changes of it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cardOf,
  fakeCache,
  BASE,
  libraryOf,
  server,
  version,
  type FakeCache,
} from '../testing/device';
import { createLiveShelf } from './live';
import { ADMINISTRATOR, type Awaiting, type Differences } from './shared';

const sample = version(1);
const other = version(1, 'other');
const late = version(1, 'late', true);
const early = version(1, 'early', true);
const lateCard = { ...cardOf('late', late.file), coverAddress: 'new-books/late/cover/C.svg' };
const NONE: Differences = { format: 1, add: [], hide: [] };

let cache: FakeCache;
let storage: Storage;
let served: ReturnType<typeof server>;
/** Answers left waiting until they are let go. */
let gate: Promise<void> | null;

const says = (path: string, what: unknown) => served.files.set(path, JSON.stringify(what));
const everyone = (what: Partial<Differences>) => says('new-books/shelf.json', { ...NONE, ...what });
const own = (what: Partial<Awaiting>) =>
  says('new-books/awaiting.json', {
    format: 1,
    books: [],
    held: [],
    until: Date.now() + 60_000,
    ...what,
  } satisfies Awaiting);

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  cache = fakeCache();
  localStorage.clear();
  storage = localStorage;
  gate = null;
  served = server({
    ...sample.files,
    ...other.files,
    ...late.files,
    ...early.files,
    'new-books/late/cover/C.svg': '<svg/>',
  });
  everyone({});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const app = (from: Storage | null = storage) =>
  createLiveShelf({
    library: libraryOf({ sample: sample.file, other: other.file }),
    base: BASE,
    fetcher: (url) => served.fetcher(url),
    ask: async (url) => {
      await gate;
      return served.fetcher(url);
    },
    caches: { open: async () => cache },
    storage: from,
  });
type App = ReturnType<typeof app>;
/** The books shown; with a star those that wait. */
const shown = (one: App) =>
  one.snapshot().books.map(({ id, waiting }) => (waiting ? `${id}*` : id));
const kept = (id: string) => cache.paths().filter((path) => path.includes(id));

describe('the books of the app', () => {
  it('are there at once, and stay when the server has nothing to say', async () => {
    const one = app();
    const first = one.snapshot();
    expect(shown(one)).toEqual(['sample', 'other']);
    expect(one.settled()).toBe(false);

    await one.refresh();

    // The same list: nothing is drawn anew.
    expect(one.snapshot()).toBe(first);
    expect(one.settled()).toBe(true);
  });

  it.each<[string, () => void]>([
    ['there is no network', () => (served.online = false)],
    ['the server fails', () => served.files.delete('new-books/shelf.json')],
    ['a page comes instead', () => served.files.set('new-books/shelf.json', '<!doctype html>')],
    ['a newer server says it another way', () => everyone({ format: 2 as 1, hide: ['sample'] })],
    ['a card is not one', () => everyone({ add: [{ id: 'late' } as never] })],
    [
      'a card names a file from elsewhere',
      () => everyone({ add: [{ ...lateCard, file: 'https://example.com/x.json' }] }),
    ],
  ])('are there all the same when %s', async (_case, broken) => {
    broken();
    const one = app();

    await one.refresh();

    expect(shown(one)).toEqual(['sample', 'other']);
    expect(one.settled()).toBe(true);
  });

  it('are there where nothing can be kept', async () => {
    const one = app(null);
    everyone({ add: [lateCard] });

    await one.refresh();

    expect(shown(one)).toEqual(['sample', 'other', 'late']);
  });
});

describe('what is different for everyone', () => {
  it('is shown as soon as it is known, and at once the next time, with no network', async () => {
    everyone({ add: [lateCard], hide: ['sample'] });
    const one = app();
    const heard = vi.fn();
    one.subscribe(heard);

    await one.refresh();

    expect(shown(one)).toEqual(['other', 'late']);
    expect(heard).toHaveBeenCalled();
    served.online = false;
    const next = app();
    // Before anything is asked: a book withdrawn is not seen for a moment.
    expect(shown(next)).toEqual(['other', 'late']);
    await next.refresh();
    expect(shown(next)).toEqual(['other', 'late']);
  });

  it('does not take the place of what the app itself has', async () => {
    everyone({ add: [cardOf('sample', 'new-books/sample/v0.json')] });
    const one = app();

    await one.refresh();
    await one.snapshot().open('sample');

    expect(shown(one)).toEqual(['sample', 'other']);
    expect(served.asked).toContain(sample.file);
  });

  it('waits while the reader is using the list, and comes when they move', async () => {
    const one = app();
    one.touched();
    everyone({ hide: ['sample'] });

    await one.refresh();
    expect(shown(one)).toEqual(['sample', 'other']);
    // It can still be read to the end.
    await expect(one.snapshot().open('sample')).resolves.toBeDefined();

    one.moved();
    expect(shown(one)).toEqual(['other']);
  });

  it('is what was said last, whatever comes last', async () => {
    const one = app();
    let open: () => void = () => undefined;
    gate = new Promise((resolve) => (open = resolve));
    const slow = one.refresh();
    gate = null;
    everyone({ hide: ['sample'] });
    await one.refresh();
    everyone({});
    open();
    await slow;

    expect(shown(one)).toEqual(['other']);
  });

  it('has a book published be kept as the others, and one withdrawn leave the device', async () => {
    everyone({ add: [lateCard] });
    const one = app();
    await one.refresh();
    for (const id of ['late', 'sample']) {
      expect(await (await one.snapshot().open(id)).kept).toBe(true);
    }
    await vi.waitFor(() => expect(kept('late')).toHaveLength(3));

    everyone({ hide: ['sample'] });
    await one.refresh();

    await vi.waitFor(() => expect(kept('late')).toEqual([]));
    expect(kept('sample')).toEqual([]);
    await expect(one.snapshot().open('late')).rejects.toThrow();
  });
});

describe('the books that wait', () => {
  const administrator = () => {
    storage.setItem(ADMINISTRATOR, '1');
    own({ books: [cardOf('early', early.file)] });
  };

  it('are not even asked for by the app of a reader', async () => {
    own({ books: [cardOf('early', early.file)] });
    const one = app();

    await one.refresh();

    expect(served.asked).toEqual(['new-books/shelf.json']);
    expect(shown(one)).toEqual(['sample', 'other']);
  });

  it('are shown to their administrator, with those withdrawn', async () => {
    administrator();
    everyone({ hide: ['sample'] });
    own({ books: [cardOf('early', early.file)], held: ['sample'] });
    const one = app();

    await one.refresh();

    expect(shown(one)).toEqual(['other', 'sample*', 'early*']);
  });

  it('are read, and never written on the device', async () => {
    administrator();
    const one = app();
    await one.refresh();

    const { book, kept: whole } = await one.snapshot().open('early');

    expect(book.id).toBe('early');
    expect(await whole).toBeNull();
    // Nor is there anything of them in what is remembered.
    expect(kept('early')).toEqual([]);
    expect(JSON.stringify({ ...storage })).not.toContain('early');
    expect(
      await Promise.all([...cache.entries.values()].map((one) => one.clone().text())),
    ).not.toContainEqual(expect.stringContaining('early'));
  });

  it('are kept once they are published, even if read before', async () => {
    administrator();
    const one = app();
    await one.refresh();
    await one.snapshot().open('early');
    everyone({ add: [cardOf('early', early.file)] });
    own({});

    await one.refresh();
    expect(shown(one)).toEqual(['sample', 'other', 'early']);
    expect(await (await one.snapshot().open('early')).kept).toBe(true);

    expect(kept('early')).toHaveLength(2);
  });

  it('go when the server knows no session, also from under the hands', async () => {
    administrator();
    const one = app();
    await one.refresh();
    one.touched();
    served.files.delete('new-books/awaiting.json');

    await one.refresh();

    expect(shown(one)).toEqual(['sample', 'other']);
    expect(storage.getItem(ADMINISTRATOR)).toBeNull();
  });

  it('go before anything is asked when who signed out did so in another window', async () => {
    administrator();
    const one = app();
    await one.refresh();
    served.online = false;
    storage.removeItem(ADMINISTRATOR);

    const asking = one.refresh();

    expect(shown(one)).toEqual(['sample', 'other']);
    await asking;
  });

  it('do not come back with an answer that was on its way when the session was closed', async () => {
    administrator();
    const one = app();
    let open: () => void = () => undefined;
    gate = new Promise((resolve) => (open = resolve));
    const asking = one.refresh();
    storage.removeItem(ADMINISTRATOR);
    open();
    await asking;

    expect(shown(one)).toEqual(['sample', 'other']);
  });

  it('go when the session ends, without asking', async () => {
    vi.useFakeTimers();
    administrator();
    const one = app();
    await one.refresh();
    expect(shown(one)).toContain('early*');
    const asked = served.asked.length;

    vi.advanceTimersByTime(61_000);

    expect(shown(one)).toEqual(['sample', 'other']);
    expect(served.asked).toHaveLength(asked);
  });

  it('stay for a moment without network', async () => {
    administrator();
    const one = app();
    await one.refresh();
    served.online = false;

    await one.refresh();

    expect(shown(one)).toContain('early*');
  });
});
