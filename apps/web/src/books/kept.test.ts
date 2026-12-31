/** The books kept on the device: what a new version of the app carries over, and what it drops. */
import { describe, expect, it } from 'vitest';
import { at, BASE, cardOf, fakeCache, server, version } from '../testing/device';
import { bookIdOf, carry, dropStale, forget, keepBook, remember, remembered } from './kept';

const one = version(1);
const two = version(2);
const other = version(1, 'other');

const files = (made: ReturnType<typeof version>) => Object.keys(made.files).sort();

/** A device that has kept these versions. */
async function keeping(...made: ReturnType<typeof version>[]) {
  const cache = fakeCache();
  for (const one of made) {
    await keepBook(cache, one.file, server(one.files).fetcher, BASE);
  }
  return cache;
}

describe('keeping a book', () => {
  it('keeps its file and every picture it shows', async () => {
    const cache = await keeping(one);

    expect(cache.paths()).toEqual(files(one));
  });

  it('does not ask again for what it has', async () => {
    const cache = await keeping(one);
    const served = server(one.files);

    await keepBook(cache, one.file, served.fetcher, BASE);

    expect(served.asked).toEqual([]);
  });

  it.each([
    ['is missing', undefined],
    ['is a page instead', '<!doctype html>'],
  ])('keeps no file that %s, and says it could not', async (_label, body) => {
    const cache = fakeCache();
    const served = server(one.files);
    served.files.delete(one.picture);
    if (body !== undefined) {
      served.files.set(one.picture, body);
      // Sent with the type of a page.
      served.fetcher = async (url) =>
        url === at(one.picture)
          ? new Response(body, { headers: { 'content-type': 'text/html' } })
          : server(one.files).fetcher(url);
    }

    await expect(keepBook(cache, one.file, served.fetcher, BASE)).rejects.toThrow();

    expect(cache.paths()).toEqual([one.file]);
  });

  it('knows the book of a file, and of nothing else', () => {
    expect(bookIdOf(at(one.file))).toBe('sample');
    expect(bookIdOf(at('books/a-book_2.Xy_-.json'))).toBe('a-book_2');
    expect(bookIdOf(at('new-books/a-book_2/-Xy_.json'))).toBe('a-book_2');
    expect(bookIdOf(at('new-books/shelf.json'))).toBeNull();
    expect(bookIdOf(at(one.picture))).toBeNull();
    expect(bookIdOf(at('books/.carried'))).toBeNull();
  });
});

describe('bringing in a new version of the app', () => {
  const served = () => server({ ...two.files, ...other.files });
  const books = { sample: two.file, other: other.file };

  it('brings the new version of each book that was kept, and no other', async () => {
    const cache = await keeping(one);

    await carry(cache, books, { base: BASE, fetcher: served().fetcher, everything: false });

    // The old version stays until the new app is the one in charge.
    expect(cache.paths()).toEqual(['books/.carried', ...files(one), ...files(two)].sort());
  });

  it('brings nothing on a first visit', async () => {
    const cache = fakeCache();
    const origin = served();

    await carry(cache, books, { base: BASE, fetcher: origin.fetcher, everything: false });

    expect(origin.asked).toEqual([]);
    expect(cache.paths()).toEqual(['books/.carried']);
  });

  it('brings every book in place of an app that kept them all', async () => {
    const cache = fakeCache();

    await carry(cache, books, { base: BASE, fetcher: served().fetcher, everything: true });

    expect(cache.paths()).toEqual(['books/.carried', ...files(two), ...files(other)].sort());
  });

  // The app before kept every book: a new one that could not would leave readers with less.
  it('does not take its place while a book it has to keep cannot be had', async () => {
    const cache = fakeCache();
    const origin = served();
    origin.files.delete(other.picture);

    await expect(
      carry(cache, books, { base: BASE, fetcher: origin.fetcher, everything: true }),
    ).rejects.toThrow();

    expect(cache.paths()).not.toContain('books/.carried');
  });

  it('otherwise goes on without what cannot be had: the older one is still there', async () => {
    const cache = await keeping(one);
    const origin = served();
    origin.online = false;

    await carry(cache, books, { base: BASE, fetcher: origin.fetcher, everything: false });

    expect(cache.paths()).toEqual(['books/.carried', ...files(one)].sort());
  });
});

describe('once a new version is in charge', () => {
  const books = { sample: two.file, other: other.file };

  it('drops the older version of a book whose new one is all there', async () => {
    const cache = await keeping(one, two, other);

    await dropStale(cache, books, BASE);

    expect(cache.paths()).toEqual([...files(two), ...files(other)].sort());
  });

  it('keeps the older version while the new one is not all there', async () => {
    const cache = await keeping(one, two);
    cache.entries.delete(at(two.picture));

    await dropStale(cache, books, BASE);

    expect(cache.paths()).toEqual([...files(one), two.file].sort());
  });

  it('drops a book the library no longer has, and keeps its own mark', async () => {
    const cache = await keeping(one, other);
    await carry(cache, {}, { base: BASE, fetcher: server({}).fetcher, everything: false });

    await dropStale(cache, { other: other.file }, BASE);

    expect(cache.paths()).toEqual(['books/.carried', ...files(other)].sort());
  });
});

describe('what the page was told of the books', () => {
  const told = {
    format: 1,
    add: [cardOf('late', 'new-books/late/v1.json')],
    hide: ['other'],
  } as const;
  const differences = { ...told, add: [...told.add], hide: [...told.hide] };

  it('is there for the worker, also once a new version is in charge', async () => {
    const cache = await keeping(one);
    expect(await remembered(cache, BASE)).toBeNull();

    await remember(cache, differences, BASE);
    await dropStale(cache, { sample: one.file }, BASE);

    expect(await remembered(cache, BASE)).toEqual(differences);
    expect(cache.paths()).toEqual(['books/.differences', ...files(one)].sort());
  });

  it('is nothing when it cannot be read', async () => {
    const cache = fakeCache();
    await cache.put(at('books/.differences'), new Response('<!doctype html>'));

    expect(await remembered(cache, BASE)).toBeNull();
  });
});

describe('a book withdrawn', () => {
  const none = { format: 1 as const, add: [], hide: [] };

  it('goes from the device in every version, and what others share with it stays', async () => {
    // The two books have the same picture.
    const cache = await keeping(one, two, other);
    expect(one.picture).toBe(other.picture);

    await forget(cache, { ...none, hide: ['sample'] }, BASE);

    expect(cache.paths()).toEqual(files(other));
  });

  it('goes with all that is at its address when it was never part of the app', async () => {
    const late = version(1, 'late', true);
    const cache = await keeping(one, late);
    await cache.put(at('new-books/late/cover/C0ver.svg'), new Response('<svg/>'));

    await forget(cache, { ...none, add: [cardOf('late', late.file)] }, BASE);
    expect(cache.paths()).toHaveLength(5);
    await forget(cache, none, BASE);

    expect(cache.paths()).toEqual(files(one));
  });

  it('is all that goes: what another version of the app has brought is left', async () => {
    const cache = await keeping(one, two);
    await carry(cache, {}, { base: BASE, fetcher: server({}).fetcher, everything: false });

    await forget(cache, { ...none, hide: ['other'] }, BASE);

    expect(cache.paths()).toEqual(['books/.carried', ...files(one), ...files(two)].sort());
  });
});
