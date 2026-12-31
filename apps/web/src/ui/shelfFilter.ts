/**
 * The filter of the library last shown, kept for the next visit and for the links that lead back to
 * the library, with the page it was left at. Where the browser keeps nothing, it lasts as long as
 * the page.
 */
import { filterAddress, readFilter, type Filter } from '../books/filters';
import { shelfAddress } from '../books/paging';
import { browserKeyValueStore } from '../platform/storage';

const PREFERENCE = 'bivio.shelf';

let last = filterAddress({ genre: null, age: null });
let read = false;

export function libraryAddress(): string {
  if (!read) {
    read = true;
    try {
      const storage = browserKeyValueStore();
      if (storage) {
        last = filterAddress(readFilter(storage.getItem(PREFERENCE) ?? ''));
      }
    } catch {
      // Nothing kept: the whole library.
    }
  }
  return last;
}

export function rememberShelf(filter: Filter, page: number): void {
  read = true;
  // The page is for the way back of this visit; the next one starts from the first.
  last = shelfAddress(filter, page);
  try {
    browserKeyValueStore()?.setItem(PREFERENCE, filterAddress(filter));
  } catch {
    // Still the filter of this visit.
  }
}

/**
 * The app opened on the bare library shows it as last left. From then on the address says what is
 * shown, so that going back and forth is true to what was seen.
 */
export function restoreFilter(): void {
  const { hash } = window.location;
  if (hash === '' || hash === '#/') {
    read = false;
    const address = libraryAddress();
    if (address !== '#/') {
      window.history.replaceState(null, '', address);
    }
  }
}
