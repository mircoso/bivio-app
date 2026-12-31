import { describe, expect, it } from 'vitest';
import type { Listing } from './listing';
import { sorted, SORTS, type Sort } from './sorting';

interface Given {
  order?: number;
  published?: string;
  age?: number;
  minutes?: number;
  /** The language the title is written in. */
  language?: string;
}

/** A book known by its title: that is its id too. */
function book(
  title: string,
  { order, published, age, minutes, language = 'it' }: Given = {},
): Listing {
  return {
    id: title,
    story: {
      baseLanguage: language,
      titleKey: 'title',
      ...(order !== undefined && { order }),
      ...(published !== undefined && { published }),
      ...(age !== undefined && { audience: { minAge: age } }),
      ...(minutes !== undefined && { readingMinutes: minutes }),
    },
    locales: new Map([[language, { title }]]),
    languages: [language],
    images: new Map(),
  };
}

const titles = (books: Listing[], sort: Sort, language = 'it') =>
  sorted(books, sort, language).map(({ id }) => id);

describe('the sorts of the library', () => {
  it('are these, the first being the one of a new reader', () => {
    expect(SORTS).toEqual(['recommended', 'title', 'age', 'time', 'newest']);
  });

  it('leave the books given as they were', () => {
    const books = [book('b', { order: 2 }), book('a', { order: 1 })];
    sorted(books, 'recommended', 'it');
    expect(books.map(({ id }) => id)).toEqual(['b', 'a']);
  });

  it('recommended: the order of the author, then those without one by title', () => {
    const books = [
      book('zeta'),
      book('due', { order: 2 }),
      book('alfa'),
      book('uno', { order: 1 }),
    ];
    expect(titles(books, 'recommended')).toEqual(['uno', 'due', 'alfa', 'zeta']);
  });

  it('title: as the language of the reader sorts, without case and accents', () => {
    const books = [book('Zeta'), book('élite'), book('Eco'), book('ebano')];
    expect(titles(books, 'title')).toEqual(['ebano', 'Eco', 'élite', 'Zeta']);
  });

  it('title: without the article an Italian title begins with', () => {
    const books = [
      book('La zattera'),
      book('L’albero'),
      book("L'eco"),
      book('Il bosco'),
      book('Lo gnomo'),
      book('I cani'),
      book('Gli dei'),
      book('Le fate'),
      book('Un faro'),
      book('Una mela'),
      book('Lanterna'),
      book('A volte'),
    ];
    expect(titles(books, 'title')).toEqual([
      'A volte',
      'L’albero',
      'Il bosco',
      'I cani',
      'Gli dei',
      "L'eco",
      'Un faro',
      'Le fate',
      'Lo gnomo',
      'Lanterna',
      'Una mela',
      'La zattera',
    ]);
  });

  it('title: without the article an English title begins with', () => {
    const books = ['The zoo', 'An apple', 'A moth', 'Island', 'Then'].map((title) =>
      book(title, { language: 'en' }),
    );
    expect(titles(books, 'title', 'en')).toEqual([
      'An apple',
      'Island',
      'A moth',
      'Then',
      'The zoo',
    ]);
  });

  it('title: without uno, and without l and un before either apostrophe', () => {
    const books = [
      book('Zaino'),
      book('Uno zaino nuovo'),
      book('Un’estate'),
      book("Un'ombra"),
      book('L’aia'),
      book('Faro'),
      book('Unico'),
    ];
    expect(titles(books, 'title')).toEqual([
      'L’aia',
      'Un’estate',
      'Faro',
      "Un'ombra",
      'Unico',
      'Zaino',
      'Uno zaino nuovo',
    ]);
  });

  it('title: an article alone is a title', () => {
    const books = [book('Zeta'), book('La')];
    expect(titles(books, 'title')).toEqual(['La', 'Zeta']);
  });

  it('title: the one shown in the language of the reader', () => {
    const two: Listing = {
      ...book('Zeta'),
      locales: new Map([
        ['it', { title: 'Zeta' }],
        ['en', { title: 'The apple' }],
      ]),
      languages: ['it', 'en'],
    };
    const other = book('Mela');
    expect(titles([two, other], 'title', 'it')).toEqual(['Mela', 'Zeta']);
    expect(titles([two, other], 'title', 'en')).toEqual(['Zeta', 'Mela']);
  });

  it('age: youngest first, those that say none last', () => {
    const books = [book('nessuna'), book('grandi', { age: 14 }), book('piccoli', { age: 6 })];
    expect(titles(books, 'age')).toEqual(['piccoli', 'grandi', 'nessuna']);
  });

  it('reading time: shortest first, those that say none last', () => {
    const books = [book('nessuna'), book('lungo', { minutes: 250 }), book('breve', { minutes: 9 })];
    expect(titles(books, 'time')).toEqual(['breve', 'lungo', 'nessuna']);
  });

  it('newest: the last published first, those that say no day last', () => {
    const books = [
      book('senza'),
      book('vecchio', { published: '2025-01-02' }),
      book('nuovo', { published: '2026-12-31' }),
    ];
    expect(titles(books, 'newest')).toEqual(['nuovo', 'vecchio', 'senza']);
  });

  it.each(['age', 'time', 'newest'] as const)(
    '%s: ties fall back to the order of the author, then to the title',
    (sort) => {
      const same = { age: 12, minutes: 30, published: '2026-01-01' };
      const books = [
        book('Zeta', same),
        book('due', { ...same, order: 2 }),
        book('Alfa', same),
        book('uno', { ...same, order: 1 }),
      ];
      expect(titles(books, sort)).toEqual(['uno', 'due', 'Alfa', 'Zeta']);
      expect(titles([book('b'), book('a')], sort)).toEqual(['a', 'b']);
    },
  );
});
