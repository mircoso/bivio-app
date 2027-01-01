/** A book from the content of its file, written before or after books said what they are. */
import { describe, expect, it } from 'vitest';
import { english, italian, story } from '../testing/book';
import { listingOf } from './library';
import { bookFromPackage } from './package';

const content = (about?: Record<string, unknown>) => ({
  story,
  locales: { it: italian, en: english },
  pictures: {},
  ...(about && { about }),
});

const about = {
  genres: ['mystery' as const],
  audience: { minAge: 6 },
  layout: 'picture' as const,
  letters: 'capitals' as const,
  readingMinutes: 30,
};

describe('the file of a book', () => {
  it('without what a book says of itself, as an older app wrote it, is read', () => {
    const book = bookFromPackage(content(), 'sample');

    for (const key of Object.keys(about)) {
      expect(book.story).not.toHaveProperty(key);
    }
  });

  it('gives back to the story what was kept apart from it', () => {
    expect(bookFromPackage(content(about), 'sample').story).toMatchObject(about);
  });

  it('leaves out what a newer app knows and this one does not', () => {
    const newer = {
      genres: ['western', 'mystery'],
      audience: { minAge: 40 },
      layout: 'comic',
      letters: 'runes',
      readingMinutes: 'long',
      mood: 'new',
    };

    const { story: read } = bookFromPackage(content(newer), 'sample');

    expect(read.genres).toEqual(['mystery']);
    for (const key of ['audience', 'layout', 'letters', 'readingMinutes']) {
      expect(read).not.toHaveProperty(key);
    }
  });
});

describe('what a book needs of the app', () => {
  const needing = (...needs: string[]) =>
    bookFromPackage({ ...content(), story: { ...story, needs } }, 'sample');

  it('is no part of the story when this app has it', () => {
    expect(needing('stats-in-texts').story).toEqual(bookFromPackage(content(), 'sample').story);
  });

  it('refuses the book when it is something only a newer app has', () => {
    expect(() => needing('stats-in-texts', 'songs')).toThrow(/needs/);
  });
});

describe('the plan of a map', () => {
  const mapped = {
    ...story,
    map: {
      image: { src: 'images/plan.svg', altKey: 'title', width: 100, height: 100 },
      points: [{ id: 'start', nameKey: 'title', x: 10, y: 10, sections: ['start'] }],
      ways: [
        { between: ['start', 'start'] },
        { between: ['start', 'start'], closed: { seenIn: ['start'] } },
      ],
    },
  };
  const areas = [
    { id: 'here', shape: { x: 0, y: 0, width: 100, height: 100 }, sections: ['start'] },
  ];
  const read = (plan?: unknown) =>
    bookFromPackage({ ...content(), story: mapped, ...(plan !== undefined && { plan }) }, 'sample')
      .story.map;

  it('goes back into the map, each way with its own points', () => {
    const map = read({ areas, via: [null, [[5, 5]]] });

    expect(map?.areas).toEqual(areas);
    expect(map?.ways[0]).not.toHaveProperty('via');
    expect(map?.ways[1]).toMatchObject({ closed: { seenIn: ['start'] }, via: [[5, 5]] });
  });

  it('is not there in a file written before it, and the map is read', () => {
    expect(read()).not.toHaveProperty('areas');
  });
});

describe('the card of a book', () => {
  const card = {
    id: 'sample',
    baseLanguage: 'it',
    languages: ['it'],
    titleKey: 'title',
    texts: {},
    file: 'books/sample.abc.json',
  };

  it('gives the library what the book says of itself', () => {
    expect(listingOf({ ...card, ...about }).story).toMatchObject(about);
    expect(listingOf(card).story).not.toHaveProperty('genres');
  });
});
