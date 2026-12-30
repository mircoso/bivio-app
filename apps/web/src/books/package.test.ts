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
