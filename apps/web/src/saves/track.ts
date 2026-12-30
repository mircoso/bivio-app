/** Follows the writes of a store: whether they are all done, and whether the last one worked. */
import type { SaveStore } from './store';

export interface TrackedStore {
  store: SaveStore;
  /** Resolves once everything asked so far has been written, or has failed to be. */
  settled: () => Promise<void>;
  failing: () => boolean;
  subscribe: (listener: () => void) => () => void;
}

export function trackWrites(inner: SaveStore): TrackedStore {
  let pending: Promise<void> = Promise.resolve();
  let failing = false;
  const listeners = new Set<() => void>();
  const report = (failed: boolean) => {
    if (failing !== failed) {
      failing = failed;
      listeners.forEach((listener) => listener());
    }
  };
  return {
    store: {
      read: (storyId) => inner.read(storyId),
      write(storyId, changes) {
        const written = inner.write(storyId, changes);
        const over = written.then(
          () => report(false),
          () => report(true),
        );
        pending = Promise.all([pending, over]).then(() => undefined);
        return written;
      },
    },
    settled: () => pending,
    failing: () => failing,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
