import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { SETTLED_MS } from '../src/moderation/moves';
import { MODERATING, openedSession, READING, secretsOf, type Secrets } from '../worker/session';
import { codeAt, STEP_MS } from '../worker/totp';

export const KEY = process.env.BIVIO_E2E_KEY as string;
const secrets = () =>
  secretsOf({ MODERATION_KEY: KEY, MODERATION_TOTP: process.env.BIVIO_E2E_TOTP } as Parameters<
    typeof secretsOf
  >[0]) as Secrets;

/**
 * A code that has not been used: each is good once, and those of earlier ones no more. The phone may
 * be one step ahead; after that it is waited for, as whoever signs in does.
 */
export async function freshCode(): Promise<string> {
  // Beside the database, which remembers it too: both are made anew at each run.
  const file = join(process.env.BIVIO_E2E_STATE as string, 'last-step');
  const last = existsSync(file) ? Number(readFileSync(file, 'utf8')) : 0;
  const now = () => Math.floor(Date.now() / STEP_MS);
  await expect.poll(() => now() + 1, { timeout: 2 * STEP_MS }).toBeGreaterThan(last);
  const step = Math.max(last + 1, now());
  writeFileSync(file, String(step));
  return codeAt(secrets().seed, step);
}

/** Opens a session without the form, as the server would: signing in has tests of its own. */
export async function openSession(context: BrowserContext, domain = 'localhost'): Promise<void> {
  for (const kind of [MODERATING, READING]) {
    const [cookie] = (await openedSession(secrets(), Date.now(), kind)).split(';') as [string];
    const at = cookie.indexOf('=');
    await context.addCookies([
      {
        name: cookie.slice(0, at),
        value: cookie.slice(at + 1),
        domain,
        path: kind.path,
        httpOnly: true,
        secure: true,
        sameSite: 'Strict',
      },
    ]);
  }
}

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
