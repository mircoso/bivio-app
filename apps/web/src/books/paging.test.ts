import { describe, expect, it } from 'vitest';
import { onPage, PAGE_SIZE, pageCount, readPage, shelfAddress, validPage } from './paging';
import { NO_FILTER, readFilter } from './filters';

const books = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

describe('the pages of the library', () => {
  it('hold twelve books', () => {
    expect(PAGE_SIZE).toBe(12);
  });

  it.each([
    [0, 1],
    [1, 1],
    [12, 1],
    [13, 2],
    [24, 2],
    [25, 3],
  ])('are, for %i books, %i', (count, pages) => {
    expect(pageCount(count)).toBe(pages);
  });

  it('keep a page asked for among those there are', () => {
    expect(validPage(0, 30)).toBe(1);
    expect(validPage(2, 30)).toBe(2);
    expect(validPage(9, 30)).toBe(3);
    expect(validPage(2, 0)).toBe(1);
  });

  it('show each book once, in its turn', () => {
    expect(onPage(books(30), 1)).toEqual(books(12));
    expect(onPage(books(30), 3)).toEqual([25, 26, 27, 28, 29, 30]);
    expect([1, 2, 3].flatMap((page) => onPage(books(30), page))).toEqual(books(30));
  });
});

describe('the address of a page', () => {
  it('says nothing of the first one', () => {
    expect(shelfAddress(NO_FILTER)).toBe('#/');
    expect(shelfAddress(NO_FILTER, 1)).toBe('#/');
    expect(shelfAddress({ genre: 'mystery', age: null }, 1)).toBe('#/?genre=mystery');
  });

  it('says the others beside the filter', () => {
    expect(shelfAddress(NO_FILTER, 2)).toBe('#/?page=2');
    const filter = { genre: 'mystery', age: 14 };
    const address = shelfAddress(filter, 3);
    expect(address).toBe('#/?genre=mystery&age=14&page=3');
    expect(readPage(address)).toBe(3);
    expect(readFilter(address)).toEqual(filter);
  });

  it.each(['', '#/', '#/?page=', '#/?page=0', '#/?page=-2', '#/?page=1.5', '#/?page=two'])(
    'is the first page for %j',
    (address) => {
      expect(readPage(address)).toBe(1);
    },
  );
});
