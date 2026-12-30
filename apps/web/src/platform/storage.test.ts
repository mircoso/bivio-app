import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserDatabase, browserKeyValueStore, browserWorkers } from './storage';

/** A window and a navigator that refuse to hand out what keeps data. */
function forbidding(...names: string[]) {
  const target = {};
  for (const name of names) {
    Object.defineProperty(target, name, {
      get: () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
  }
  return target;
}

describe('what the browser lets a page keep', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is handed over where it is allowed', () => {
    const storage = {};
    const database = {};
    const workers = {};
    const window = { localStorage: storage, indexedDB: database };

    expect(browserKeyValueStore(window as never)).toBe(storage);
    expect(browserDatabase(window as never)).toBe(database);
    expect(browserWorkers({ serviceWorker: workers } as never)).toBe(workers);
  });

  it('is nothing where even asking for it throws', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const window = forbidding('localStorage', 'indexedDB') as never;

    expect(browserKeyValueStore(window)).toBeNull();
    expect(browserDatabase(window)).toBeNull();
    expect(browserWorkers(forbidding('serviceWorker') as never)).toBeNull();
  });

  it('is nothing where there is no such thing', () => {
    expect(browserKeyValueStore({ localStorage: null } as never)).toBeNull();
    expect(browserDatabase({} as never)).toBeNull();
    expect(browserWorkers({} as never)).toBeNull();
  });
});
