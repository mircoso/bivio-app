/** The order of the library the reader has chosen, kept on the device for the next visit. */
import { isSort, type Sort } from '../books/sorting';
import { browserKeyValueStore } from '../platform/storage';

const PREFERENCE = 'bivio.sort';

/**
 * The choice the device could not keep, being full or keeping nothing: it lasts as long as the
 * page. Null while what the device keeps is true.
 */
let unkept: Sort | null = null;

export function readSort(): Sort {
  if (unkept !== null) {
    return unkept;
  }
  try {
    const storage = browserKeyValueStore();
    if (storage) {
      const saved = storage.getItem(PREFERENCE);
      return isSort(saved) ? saved : 'recommended';
    }
  } catch {
    // Nothing kept: the order of the author.
  }
  return 'recommended';
}

export function rememberSort(sort: Sort): void {
  unkept = sort;
  try {
    const storage = browserKeyValueStore();
    if (storage) {
      storage.setItem(PREFERENCE, sort);
      unkept = null;
    }
  } catch {
    // Still the order of this visit.
  }
}
