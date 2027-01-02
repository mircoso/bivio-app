import type { Genre } from '@bivio/engine';
import { describe, expect, it } from 'vitest';
import { ageBands, filterAddress, filtersOffered, matching, offered, readFilter } from './filters';

const book = (id: string, genres?: Genre[], minAge?: number) => ({
  id,
  story: {
    ...(genres && { genres }),
    ...(minAge !== undefined && { audience: { minAge } }),
  },
});

const books = [
  book('a', ['mystery'], 12),
  book('b', ['adventure', 'fantasy'], 6),
  book('c', ['mystery', 'adventure'], 14),
];
const ids = (list: { id: string }[]) => list.map(({ id }) => id);

describe('what the library can be filtered by', () => {
  it('offers the genres of the books, in the order of the list', () => {
    expect(filtersOffered(books).genres).toEqual(['fantasy', 'adventure', 'mystery']);
  });

  it('offers the bands of the app that hold a book, and no other', () => {
    expect(ageBands(books)).toEqual([
      { from: 6, to: 8 },
      { from: 12, to: 13 },
      { from: 14, to: 17 },
    ]);
  });

  it('puts a book in the band its age falls in, and those for adults in one of their own', () => {
    const near = [
      book('a', [], 5),
      book('b', [], 6),
      book('c', [], 7),
      book('teens', [], 14),
      book('older', [], 17),
      book('adults', [], 18),
    ];

    expect(ageBands(near)).toEqual([
      { from: 3, to: 5 },
      { from: 6, to: 8 },
      { from: 14, to: 17 },
      { from: 18, to: null },
    ]);
    expect(ids(matching(near, { genre: null, age: 6 }))).toEqual(['b', 'c']);
    expect(ids(matching(near, { genre: null, age: 3 }))).toEqual(['a']);
    expect(ids(matching(near, { genre: null, age: 14 }))).toEqual(['teens', 'older']);
    expect(ids(matching(near, { genre: null, age: 18 }))).toEqual(['adults']);
  });

  it('has a band for every age a book may declare', () => {
    for (let age = 3; age <= 18; age += 1) {
      expect(ageBands([book('a', [], age)]), String(age)).toHaveLength(1);
    }
  });

  it('offers no filter that could not change what is shown', () => {
    expect(filtersOffered([book('a', ['mystery'], 12)])).toEqual({ genres: [], ages: [] });
    const alike = [book('a', ['mystery'], 12), book('b', ['mystery'], 12)];
    expect(filtersOffered(alike)).toEqual({ genres: [], ages: [] });
    expect(filtersOffered([book('a'), book('b')])).toEqual({ genres: [], ages: [] });
  });

  it('offers a filter that leaves out a book saying nothing', () => {
    const offeredFor = filtersOffered([book('a', ['mystery'], 12), book('b')]);

    expect(offeredFor.genres).toEqual(['mystery']);
    expect(offeredFor.ages).toEqual([{ from: 12, to: 13 }]);
  });
});

describe('the books a filter keeps', () => {
  it('are those of the genre and of the band of age', () => {
    expect(ids(matching(books, { genre: null, age: null }))).toEqual(['a', 'b', 'c']);
    expect(ids(matching(books, { genre: 'adventure', age: null }))).toEqual(['b', 'c']);
    expect(ids(matching(books, { genre: null, age: 12 }))).toEqual(['a']);
    expect(ids(matching(books, { genre: 'adventure', age: 12 }))).toEqual([]);
  });

  it('drops what no book offers', () => {
    expect(offered(books, { genre: 'humour', age: 9 })).toEqual({ genre: null, age: null });
    expect(offered(books, { genre: 'mystery', age: 6 })).toEqual({ genre: 'mystery', age: 6 });
  });
});

describe('the address of a filter', () => {
  it('is the library itself when nothing is filtered', () => {
    expect(filterAddress({ genre: null, age: null })).toBe('#/');
  });

  it('says what is filtered, and is read back', () => {
    const filter = { genre: 'fairy-tale', age: 6 };
    expect(filterAddress(filter)).toBe('#/?genre=fairy-tale&age=6');
    expect(readFilter(filterAddress(filter))).toEqual(filter);
  });

  it('reads nothing filtered from a bare address or a damaged one', () => {
    expect(readFilter('')).toEqual({ genre: null, age: null });
    expect(readFilter('#/')).toEqual({ genre: null, age: null });
    expect(readFilter('#/?age=abc&genre=')).toEqual({ genre: null, age: null });
  });
});
