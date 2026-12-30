/**
 * The only way the app reaches what keeps data in the browser. Where the reader has forbidden sites
 * to keep anything, merely reading one of these properties throws, so none is read anywhere else:
 * the lint refuses it.
 */

/** Null where the browser does not have it or does not allow it. */
function allowed<T>(read: () => T | null | undefined): T | null {
  try {
    return read() ?? null;
  } catch (error) {
    console.warn('The browser does not allow keeping data here', error);
    return null;
  }
}

export const browserKeyValueStore = (from: Window = window) => allowed(() => from.localStorage);

export const browserDatabase = (from: Window = window) => allowed(() => from.indexedDB);

/** The stores of files kept for reading with no network. */
export const browserCaches = (from: Window = window) => allowed(() => from.caches);

export const browserWorkers = (from: Navigator = navigator) => allowed(() => from.serviceWorker);
