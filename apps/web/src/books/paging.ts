/** The pages of the library: which books each shows, and the address that says it. */
import { filterAddress, type Filter } from './filters';

export const PAGE_SIZE = 12;

/** An empty library is one page too. */
export const pageCount = (books: number) => Math.max(1, Math.ceil(books / PAGE_SIZE));

/** The page asked for, or the nearest there is. */
export const validPage = (page: number, books: number) =>
  Math.min(Math.max(1, page), pageCount(books));

export const onPage = <T>(books: readonly T[], page: number): T[] =>
  books.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

/** The page an address says, counted from 1: the first when it says none that could be. */
export function readPage(address: string): number {
  const at = address.indexOf('?');
  const page = Number(new URLSearchParams(at < 0 ? '' : address.slice(at + 1)).get('page'));
  return Number.isInteger(page) && page > 0 ? page : 1;
}

export function shelfAddress(filter: Filter, page = 1): string {
  const address = filterAddress(filter);
  return page > 1 ? `${address}${address.includes('?') ? '&' : '?'}page=${page}` : address;
}
