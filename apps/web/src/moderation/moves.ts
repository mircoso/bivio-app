/**
 * A press on an entry that has just moved was aimed at what was there before it. Nothing on the page
 * is meant to move by itself (`Moderation.tsx`): this is for what nobody foresaw, where a wrong press
 * could publish something.
 */

/** Longer than it takes to see that the page has changed and to hold back a press. */
export const SETTLED_MS = 500;

export interface Moves {
  /** Whether an entry is not where it was a moment ago. Scrolling does not count. */
  justMoved: (entry: Element) => boolean;
  stop: () => void;
}

/** Watches the entries that are in the main part of the page, now and later. */
export function watchMoves(main: HTMLElement, entries: string): Moves {
  const places = new WeakMap<Element, { top: number; since: number }>();
  const look = () => {
    const now = performance.now();
    for (const entry of main.querySelectorAll(entries)) {
      const top = entry.getBoundingClientRect().top + window.scrollY;
      const had = places.get(entry);
      if (had === undefined) {
        places.set(entry, { top, since: -Infinity });
      } else if (Math.abs(had.top - top) >= 1) {
        places.set(entry, { top, since: now });
      }
    }
  };
  // Told after the page has been laid out and before it is painted: no reader has seen it yet.
  const observer = new ResizeObserver(look);
  observer.observe(main);
  // What is above can move it too.
  if (main.previousElementSibling) {
    observer.observe(main.previousElementSibling);
  }
  return {
    justMoved: (entry) => performance.now() - (places.get(entry)?.since ?? -Infinity) < SETTLED_MS,
    stop: () => observer.disconnect(),
  };
}
