// @vitest-environment node
// What a build makes of the book folders: what the library shows, and one file per book.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { makeLibrary as build } from '../build/library';
import { loadCatalogue, readBook } from '../src/books/catalogue';
import type { BookPackage } from '../src/books/library';
import { bookFromPackage } from '../src/books/package';
import { english, italian, story } from '../src/testing/book';

const folders: string[] = [];
const makeLibrary = (from: readonly string[], options = {}) => build(from, loadCatalogue, options);
afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true })));

const cover = { src: 'images/cover.svg', altKey: 'alt.cover' };
const scene = { src: 'images/hall.svg', altKey: 'alt.hall' };
const illustrated = {
  ...story,
  cover,
  sections: { ...story.sections, hall: { ...story.sections.hall, image: scene } },
};
const alts = { 'alt.cover': 'Green', 'alt.hall': 'Dark' };

/** A folder of books on disk: path from it, content. */
function books(files: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), 'bivio-books-'));
  folders.push(root);
  for (const [path, content] of Object.entries(files)) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}

const sample = (changes: Record<string, unknown> = {}) =>
  books({
    'sample/story.json': illustrated,
    'sample/locales/it.json': { ...italian, ...alts },
    'sample/locales/en.json': { ...english, ...alts },
    'sample/images/cover.svg': '<svg>cover</svg>',
    'sample/images/hall.svg': '<svg>hall</svg>',
    'sample/images/unused.svg': '<svg>unused</svg>',
    'sample/images/README.md': 'notes',
    ...changes,
  });

const packageOf = (library: ReturnType<typeof build>, id = 'sample') => {
  const card = library.data.books.find((book) => book.id === id);
  return JSON.parse(String(library.files.get(card?.file as string))) as {
    story: unknown;
    locales: Record<string, unknown>;
    pictures: Record<string, string>;
  };
};

describe('the library of a build', () => {
  it('puts on the card what the library shows of a book, and keeps it apart from the story', () => {
    const about = {
      genres: ['mystery'],
      audience: { minAge: 6 },
      layout: 'picture',
      letters: 'capitals',
      readingMinutes: 30,
    };
    const scenes = Object.fromEntries(
      Object.entries(story.sections).map(([id, section]) => [id, { ...section, image: scene }]),
    );
    const library = makeLibrary([
      sample({ 'sample/story.json': { ...illustrated, sections: scenes, ...about } }),
    ]);

    expect(library.data.books[0]).toMatchObject(about);
    const written = packageOf(library) as unknown as { about: unknown; story: object };
    expect(written.about).toEqual(about);
    // An app installed before these existed refuses a story with a key it does not know.
    for (const key of Object.keys(about)) {
      expect(written.story).not.toHaveProperty(key);
    }
  });

  it('keeps the place on the shelf on the card alone: moving a book leaves its file as it was', () => {
    const at = (order: number) =>
      makeLibrary([
        sample({
          'sample/story.json': {
            ...illustrated,
            readingMinutes: 30,
            order,
            published: '2026-12-31',
          },
        }),
      ]);
    const library = at(10);
    const [card] = library.data.books;

    expect(card).toMatchObject({ order: 10, published: '2026-12-31', readingMinutes: 30 });
    const written = packageOf(library) as unknown as { about: object; story: object };
    expect(written.about).toEqual({ readingMinutes: 30 });
    expect(written.story).not.toHaveProperty('order');
    expect(written.story).not.toHaveProperty('published');
    expect(at(20).data.books[0]?.file).toBe(card?.file);
  });

  it('says nothing of them for a book that says nothing', () => {
    const library = makeLibrary([sample()]);

    expect(library.data.books[0]).not.toHaveProperty('genres');
    expect(packageOf(library)).not.toHaveProperty('about');
  });

  it('keeps what a map declares of areas and of the shape of its ways apart from the story', () => {
    const areas = [
      { id: 'here', shape: { x: 0, y: 0, width: 100, height: 100 }, sections: ['start', 'hall'] },
    ];
    const map = {
      image: { ...scene, width: 100, height: 100 },
      points: [
        { id: 'start', nameKey: 'alt.hall', x: 10, y: 10, sections: ['start'] },
        { id: 'hall', nameKey: 'alt.hall', x: 90, y: 90, sections: ['hall'] },
      ],
      ways: [{ between: ['start', 'hall'], via: [[10, 90]] }],
    };
    const library = makeLibrary([
      sample({ 'sample/story.json': { ...illustrated, map: { ...map, areas } } }),
    ]);
    const written = packageOf(library) as unknown as {
      story: { map: { ways: object[] } };
      plan: unknown;
    };

    // What an app installed before areas existed accepts of a map, and nothing more.
    expect(Object.keys(written.story.map).sort()).toEqual(['image', 'points', 'ways']);
    expect(written.story.map.ways).toEqual([{ between: ['start', 'hall'] }]);
    expect(written.plan).toEqual({ areas, via: [[[10, 90]]] });
  });

  it('writes no plan for a map without them', () => {
    expect(packageOf(makeLibrary([sample()]))).not.toHaveProperty('plan');
  });

  describe('with a number of the game in a text', () => {
    const told = (text: string) => {
      const changes = { 'sample/locales/en.json': { ...english, ...alts, 'start.text': text } };
      return packageOf(makeLibrary([sample(changes)])) as BookPackage;
    };

    it('asks for an app that can write it, whatever the language it is in', () => {
      const written = told('You have {stat:coins} coins.');

      expect(written.story).toEqual({ ...illustrated, needs: ['stats-in-texts'] });
      expect(bookFromPackage(written, 'sample').story).not.toHaveProperty('needs');
      // An app installed before reads the story as it is, and refuses a key it does not know.
      const before = new Map(Object.entries(written.locales));
      expect(() => readBook('sample', written.story, before, {})).toThrow(/needs/);
    });

    it('is not asked of a book that says none: its file is as it always was', () => {
      expect(told('You have {name} coins.').story).toEqual(illustrated);
    });

    it('is asked of the books of this repository only where they say one', () => {
      const library = makeLibrary([fileURLToPath(new URL('../../../stories', import.meta.url))]);

      expect(library.data.books.length).toBeGreaterThan(0);
      for (const { id } of library.data.books) {
        const written = packageOf(library, id);
        const says = JSON.stringify(written.locales).includes('{stat:');
        expect(Object.hasOwn(written.story as object, 'needs'), id).toBe(says);
      }
    });
  });

  it('gives for each book only what the library shows', () => {
    const { data } = makeLibrary([sample()]);

    expect(data.books).toEqual([
      {
        id: 'sample',
        baseLanguage: 'it',
        languages: ['it', 'en'],
        titleKey: 'title',
        descriptionKey: 'description',
        cover,
        coverAddress: expect.stringMatching(/^assets\/covers\/[\w-]{12}\.svg$/),
        texts: {
          it: { title: italian.title, description: italian.description, 'alt.cover': 'Green' },
          en: { title: english.title, description: english.description, 'alt.cover': 'Green' },
        },
        file: expect.stringMatching(/^books\/sample\.[\w-]{12}\.json$/),
      },
    ]);
    // Not a word of its pages, nor their pictures.
    const whole = JSON.stringify(data);
    expect(whole).not.toContain('hall.svg');
    expect(whole).not.toContain('atrio');
  });

  it('puts the whole book in one file, with the address of every picture it shows', () => {
    const library = makeLibrary([sample()]);
    const whole = packageOf(library);

    expect(whole.story).toEqual(illustrated);
    expect(Object.keys(whole.locales).sort()).toEqual(['en', 'it']);
    expect(whole.pictures).toEqual({
      'images/cover.svg': library.data.books[0]?.coverAddress,
      'images/hall.svg': expect.stringMatching(/^assets\/img\/[\w-]{12}\.svg$/),
    });
    for (const address of Object.values(whole.pictures)) {
      expect(library.files.has(address), address).toBe(true);
    }
    // What no page shows is not published.
    expect([...library.files.keys()].filter((name) => name.startsWith('assets/'))).toHaveLength(2);
  });

  it('names the file of a book after its content, pictures included', () => {
    const file = (folder: string) => makeLibrary([folder]).data.books[0]?.file;
    const first = file(sample());

    expect(file(sample())).toBe(first);
    expect(
      file(sample({ 'sample/locales/it.json': { ...italian, ...alts, 'hall.text': 'x' } })),
    ).not.toBe(first);
    expect(file(sample({ 'sample/images/hall.svg': '<svg>other</svg>' }))).not.toBe(first);
  });

  it('leaves aside what cannot be read as a book, and says so', () => {
    const root = sample({
      'torn/story.json': { id: 'torn' },
      'torn/locales/it.json': italian,
      'sample/locales/pt_BR.json': italian,
    });

    const { data, broken } = makeLibrary([root]);

    expect(data.books.map((book) => book.id)).toEqual(['sample']);
    expect(data.broken).toEqual(['torn']);
    expect(broken).toEqual([
      { folder: 'torn', id: 'torn', why: expect.stringMatching(/^Invalid story[^]*titleKey/) },
    ]);
    expect(data.skipped).toEqual(['sample/locales/pt_BR.json']);
  });

  it('takes a book from the folder it was read in, not from another giving the same id', () => {
    const root = sample({
      'aaa/story.json': { id: 'sample' },
      'aaa/locales/it.json': italian,
    });

    const library = makeLibrary([root]);

    expect(library.data.broken).toEqual(['aaa']);
    expect(library.broken).toEqual([
      { folder: 'aaa', id: 'sample', why: expect.stringContaining('Invalid story') },
    ]);
    expect(packageOf(library).story).toEqual(illustrated);
  });

  it('says of a second book with the same id that it is one, and names no id where there is none', () => {
    const root = sample({
      'again/story.json': illustrated,
      'again/locales/it.json': { ...italian, ...alts },
      'blank/story.json': [],
    });

    expect(makeLibrary([root]).broken).toEqual([
      { folder: 'blank', why: expect.stringContaining('Invalid story') },
      { folder: 'sample', id: 'sample', why: 'Another folder has a book with the id "sample"' },
    ]);
  });

  it('takes the books of every folder, and none where there is no folder', () => {
    const second = books({
      'second/story.json': { ...story, id: 'second' },
      'second/locales/it.json': italian,
    });

    const { data } = makeLibrary([sample(), second, join(second, 'absent')]);

    expect(data.books.map((book) => book.id)).toEqual(['sample', 'second']);
    expect(makeLibrary([join(second, 'absent')])).toEqual({
      data: { books: [], broken: [], skipped: [] },
      files: new Map(),
      sources: [],
      broken: [],
    });
  });

  it('publishes the picture of a map with the others', () => {
    const chart = { src: 'images/town.svg', altKey: 'alt.hall', width: 8, height: 6 };
    const point = { id: 'hall', nameKey: 'alt.hall', x: 1, y: 1, sections: ['hall'] };
    const library = makeLibrary([
      sample({
        'sample/story.json': { ...illustrated, map: { image: chart, points: [point], ways: [] } },
        'sample/images/town.svg': '<svg>town</svg>',
      }),
    ]);

    const address = packageOf(library).pictures['images/town.svg'] as string;

    expect(address).toMatch(/^assets\/img\/[\w-]{12}\.svg$/);
    expect(library.files.has(address)).toBe(true);
  });

  it('says which files it has read, for the server to watch', () => {
    const root = sample();

    const { sources } = makeLibrary([root]);

    expect(sources).toContain(join(root, 'sample', 'story.json'));
    expect(sources).toContain(join(root, 'sample', 'images', 'hall.svg'));
  });
});

describe('books that wait', () => {
  it('have every file at an address with the book in it, and none where the others are', () => {
    const { data, files } = makeLibrary([sample()], { apart: true });
    const [card] = data.books;

    expect(card?.file).toMatch(/^new-books\/sample\/[\w-]+\.json$/);
    expect(card?.coverAddress).toMatch(/^new-books\/sample\/cover\/[\w-]+\.svg$/);
    expect([...files.keys()].filter((file) => !file.startsWith('new-books/sample/'))).toEqual([]);
    const { pictures } = JSON.parse(String(files.get(card?.file as string))) as {
      pictures: Record<string, string>;
    };
    expect(pictures).toEqual({
      'images/cover.svg': card?.coverAddress,
      'images/hall.svg': expect.stringMatching(/^new-books\/sample\/img\/[\w-]+\.svg$/),
    });
  });
});
