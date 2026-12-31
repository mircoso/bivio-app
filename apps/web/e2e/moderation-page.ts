import type { Page } from '@playwright/test';
import { SETTLED_MS } from '../src/moderation/moves';

/**
 * Waits until the entries have been in one place for long enough to be pressed: the page has just
 * been opened, its fonts arrive, and a press on what has just moved is not heard.
 */
export async function settled(page: Page): Promise<void> {
  await page.waitForFunction(
    ({ long, seen }) => {
      const entries = document.querySelectorAll('.opinions > li');
      const now = Array.from(
        entries,
        (entry) => entry.getBoundingClientRect().top + scrollY,
      ).join();
      const had = document.documentElement.dataset;
      if (had[seen] !== now) {
        had[seen] = now;
        had.since = String(performance.now());
      }
      return performance.now() - Number(had.since) > long;
    },
    { long: SETTLED_MS, seen: 'places' },
  );
}
