/** Bringing a book when it is opened, from the device or from the network. */
import { describe, expect, it } from 'vitest';
import { at, BASE, fakeCache, libraryOf, server, version, type FakeCache } from '../testing/device';
import type { Book } from './catalogue';
import { keepBook } from './kept';
import { createShelf } from './shelf';

const one = version(1);
const two = version(2);

function shelf(
  served: ReturnType<typeof server>,
  cache: FakeCache | null,
  file: string = one.file,
) {
  return createShelf({
    library: libraryOf({ sample: file }),
    base: BASE,
    fetcher: served.fetcher,
    caches: cache && { open: async () => cache },
  });
}

describe('the shelf', () => {
  it('lists the books without asking for any of them', () => {
    const served = server(one.files);

    const catalogue = shelf(served, fakeCache());

    expect(catalogue.books.map((book) => [book.id, book.languages])).toEqual([
      ['sample', ['it', 'en']],
    ]);
    expect(catalogue.peek('sample')).toBeUndefined();
    expect(served.asked).toEqual([]);
  });

  it('brings a book when it is opened, and keeps the whole of it', async () => {
    const cache = fakeCache();
    const catalogue = shelf(server(one.files), cache);

    const { book, kept } = await catalogue.open('sample');

    expect(book.story.sections.hall).toBeDefined();
    expect(book.images.get('images/hall.svg')).toBe(one.picture);
    expect(await kept).toBe(true);
    expect(cache.paths()).toEqual([one.picture, one.file].sort());
    expect(catalogue.peek('sample')?.book).toBe(book);
  });

  it('reads a book kept before with no network', async () => {
    const cache = fakeCache();
    const served = server(one.files);
    await (
      await shelf(served, cache).open('sample')
    ).kept;
    served.online = false;

    const { book, kept } = await shelf(served, cache).open('sample');

    expect(book.id).toBe('sample');
    expect(await kept).toBe(true);
  });

  it('cannot open offline a book never opened, and can once the network is back', async () => {
    const served = server(one.files);
    served.online = false;
    const catalogue = shelf(served, fakeCache());

    await expect(catalogue.open('sample')).rejects.toThrow();
    expect(catalogue.peek('sample')).toBeUndefined();
    served.online = true;

    await expect(catalogue.open('sample')).resolves.toBeDefined();
  });

  it('asks once for a book opened twice at the same time', async () => {
    const served = server(one.files);
    const catalogue = shelf(served, fakeCache());

    const [first, second] = await Promise.all([catalogue.open('sample'), catalogue.open('sample')]);

    expect(first.book).toBe(second.book);
    expect(served.asked.filter((path) => path === one.file)).toHaveLength(1);
  });

  // A newer app whose version of the book is not on the device yet: the older one is read, whole.
  it('reads the older version kept while the new one cannot be had', async () => {
    const cache = fakeCache();
    await (
      await shelf(server(one.files), cache).open('sample')
    ).kept;
    const served = server(two.files);
    served.online = false;

    const { book, kept } = await shelf(served, cache, two.file).open('sample');

    expect(book.images.get('images/hall.svg')).toBe(one.picture);
    expect(book.locales.get('it')?.['alt.hall']).toBe('Atrio 1');
    expect(await kept).toBe(true);
  });

  /** A device that keeps version 1 whole, and a server where the picture of 2 is not to be had. */
  async function updatedWithoutItsPicture() {
    const cache = fakeCache();
    await (
      await shelf(server(one.files), cache).open('sample')
    ).kept;
    const served = server(two.files);
    served.files.delete(two.picture);
    return { cache, served };
  }

  const altOf = (opened: { book: Book }) => opened.book.locales.get('it')?.['alt.hall'];

  it('reads the older version whole while a picture of the new one cannot be had', async () => {
    const { cache, served } = await updatedWithoutItsPicture();

    const opened = await shelf(served, cache, two.file).open('sample');

    expect(altOf(opened)).toBe('Atrio 1');
    expect(opened.book.images.get('images/hall.svg')).toBe(one.picture);
    expect(await opened.kept).toBe(true);
  });

  // An earlier version of the app, or its worker, may have kept the file and not the pictures.
  it('does the same with no network when only the file of the new one is here', async () => {
    const { cache, served } = await updatedWithoutItsPicture();
    await expect(keepBook(cache, two.file, served.fetcher, BASE)).rejects.toThrow();
    expect(cache.paths()).toContain(two.file);
    served.online = false;

    const opened = await shelf(served, cache, two.file).open('sample');

    expect(altOf(opened)).toBe('Atrio 1');
  });

  it('takes the new version once its pictures can be had', async () => {
    const { cache, served } = await updatedWithoutItsPicture();
    await shelf(served, cache, two.file).open('sample');

    const opened = await shelf(server(two.files), cache, two.file).open('sample');

    expect(altOf(opened)).toBe('Atrio 2');
    expect(await opened.kept).toBe(true);
    expect(cache.paths()).toContain(two.picture);
  });

  it('prefers a whole older version to a later one that is not', async () => {
    const { cache, served } = await updatedWithoutItsPicture();
    await expect(keepBook(cache, two.file, served.fetcher, BASE)).rejects.toThrow();
    served.online = false;

    const opened = await shelf(served, cache, version(3).file).open('sample');

    expect(altOf(opened)).toBe('Atrio 1');
  });

  it('reads the new version short of a picture when there is no older one', async () => {
    const served = server(two.files);
    served.files.delete(two.picture);

    const opened = await shelf(served, fakeCache(), two.file).open('sample');

    expect(altOf(opened)).toBe('Atrio 2');
    expect(await opened.kept).toBe(false);
  });

  // The reader may have been playing the later of the two.
  it('reads the latest of the older versions kept', async () => {
    const cache = fakeCache();
    await (
      await shelf(server(one.files), cache).open('sample')
    ).kept;
    await (
      await shelf(server(two.files), cache, two.file).open('sample')
    ).kept;
    const served = server({});
    served.online = false;

    const { book } = await shelf(served, cache, version(3).file).open('sample');

    expect(book.locales.get('it')?.['alt.hall']).toBe('Atrio 2');
  });

  it('takes the new version as soon as it can be had, with none of the older', async () => {
    const cache = fakeCache();
    await (
      await shelf(server(one.files), cache).open('sample')
    ).kept;

    const { book } = await shelf(server(two.files), cache, two.file).open('sample');

    expect(book.images.get('images/hall.svg')).toBe(two.picture);
    expect(book.locales.get('it')?.['alt.hall']).toBe('Atrio 2');
  });

  it.each([
    ['a page sent in its place', '<!doctype html>'],
    ['a file cut short', '{"story":'],
    ['something else than a book', '{"story":{},"locales":{},"pictures":{}}'],
  ])('keeps nothing of %s', async (_label, body) => {
    const cache = fakeCache();
    const catalogue = shelf(server({ [one.file]: body }), cache);

    await expect(catalogue.open('sample')).rejects.toThrow();

    expect(cache.paths()).toEqual([]);
  });

  it('refuses the file of another book', async () => {
    const other = version(1, 'other');
    const catalogue = shelf(server({ [one.file]: other.files[other.file] as string }), fakeCache());

    await expect(catalogue.open('sample')).rejects.toThrow();
  });

  it('opens a book it cannot keep whole, and says so', async () => {
    const served = server(one.files);
    served.files.delete(one.picture);

    const { kept } = await shelf(served, fakeCache()).open('sample');

    expect(await kept).toBe(false);
  });

  it('opens a book on a device that is full, and says it is not kept', async () => {
    const cache = fakeCache();
    cache.full();

    const { book, kept } = await shelf(server(one.files), cache).open('sample');

    expect(book.id).toBe('sample');
    expect(await kept).toBe(false);
  });

  it('tries again to keep a book it could not, when it is opened again', async () => {
    const cache = fakeCache();
    cache.full();
    const catalogue = shelf(server(one.files), cache);
    expect(await (await catalogue.open('sample')).kept).toBe(false);

    cache.full(false);

    expect(catalogue.peek('sample')).toBeUndefined();
    expect(await (await catalogue.open('sample')).kept).toBe(true);
  });

  it('opens books where nothing can be kept, and claims nothing', async () => {
    const { kept } = await shelf(server(one.files), null).open('sample');

    expect(await kept).toBeNull();
  });

  it('opens books where the store of files refuses to open', async () => {
    const catalogue = createShelf({
      library: libraryOf({ sample: one.file }),
      base: BASE,
      fetcher: server(one.files).fetcher,
      caches: {
        open: () => Promise.reject(new DOMException('Not allowed', 'SecurityError')),
      },
    });

    const { kept } = await catalogue.open('sample');

    expect(await kept).toBeNull();
  });

  it('fetches from the folder of the app', async () => {
    const asked: string[] = [];
    const served = server(one.files);
    const catalogue = createShelf({
      library: libraryOf({ sample: one.file }),
      base: `${BASE}index.html?seed=1#/book/sample`,
      fetcher: (url) => {
        asked.push(url);
        return served.fetcher(url);
      },
      caches: null,
    });

    await catalogue.open('sample');

    expect(asked[0]).toBe(at(one.file));
  });
});
