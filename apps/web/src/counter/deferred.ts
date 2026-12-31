/**
 * The counter as the app has it: what counts is loaded only when there is something to count, so
 * that a copy that counts nothing, or a reader who says no, never even has it.
 */
import type { Preference } from './preference';

export interface Counter extends Preference {
  /** Whether this copy of the app counts at all. */
  readonly active: boolean;
  /** The app has been opened, as a web page or installed. */
  visit: (installed: boolean) => void;
  /** The app has been installed. */
  installed: () => void;
  opened: (bookId: string) => void;
  /** A book has been read to an ending: which one is not told. */
  ended: (bookId: string) => void;
  donate: () => void;
}

/** For where no counter is given. */
export const NO_COUNTER: Counter = {
  active: false,
  visit: () => undefined,
  installed: () => undefined,
  opened: () => undefined,
  ended: () => undefined,
  donate: () => undefined,
  browserRefuses: () => false,
  excluded: () => false,
  exclude: () => undefined,
  lasting: () => true,
};

export function deferredCounter({
  active,
  preference,
  load,
}: {
  active: boolean;
  preference: Preference;
  load: () => Promise<Counter>;
}): Counter {
  let loading: Promise<Counter> | undefined;
  const later = (tell: (counter: Counter) => void) => {
    if (!active || preference.browserRefuses() || preference.excluded()) {
      return;
    }
    loading ??= load();
    void loading.then(tell, () => {
      // Asked for again the next time; this count is lost, as with no network.
      loading = undefined;
    });
  };
  return {
    ...preference,
    active,
    visit: (installed) => later((counter) => counter.visit(installed)),
    installed: () => later((counter) => counter.installed()),
    opened: (bookId) => later((counter) => counter.opened(bookId)),
    ended: (bookId) => later((counter) => counter.ended(bookId)),
    donate: () => later((counter) => counter.donate()),
  };
}
