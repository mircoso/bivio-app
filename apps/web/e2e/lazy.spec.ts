/** Books are brought when they are opened, and kept from then on. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import {
  ABOUT,
  expectAccessible,
  expectDrawn,
  keptForOffline,
  Reading,
  test,
  ui,
} from './fixtures';
import { BUILD, startSite, type Site } from './site';

const TOWN = '#/book/town-walk';
const KEPT = /Questo libro è su questo dispositivo/;
const UNAVAILABLE = /Questo libro non è ancora su questo dispositivo/;

/** The paths of the books and pictures on the device, from the folder of the app. */
const onDevice = (page: Page) =>
  page.evaluate(async () => {
    const cache = await caches.open('bivio-books');
    const { pathname } = new URL('./', document.baseURI);
    return (
      (await cache.keys())
        .map(({ url }) => new URL(url).pathname.slice(pathname.length))
        // Not books: what the app writes for itself next to them.
        .filter((path) => !['books/.carried', 'books/.differences'].includes(path))
        .sort()
    );
  });

/** The name of the file of a book in a build. */
const fileOf = (folder: string, id: string) =>
  `books/${readdirSync(join(folder, 'books')).find((name) => name.startsWith(`${id}.`))}`;

/** All a book of a build keeps on a device: its file and the pictures it names. */
function allOf(folder: string, id: string) {
  const file = fileOf(folder, id);
  const { pictures } = JSON.parse(readFileSync(join(folder, file), 'utf8')) as {
    pictures: Record<string, string>;
  };
  return [file, ...Object.values(pictures)].sort();
}

/** Opens the page of a book and waits for all of it to be kept. */
async function openBook(page: Page, site: Site, address: string) {
  await page.goto(`${site.address}?seed=5${address}`);
  await expect(page.getByText(KEPT)).toBeVisible();
}

async function cutOff(context: BrowserContext, site: Site) {
  site.down(true);
  await context.setOffline(true);
}

test.describe('a book', () => {
  test.use({ locale: 'it-IT' });
  let site: Site;

  test.beforeEach(async () => {
    site = await startSite();
  });
  test.afterEach(() => site.close());

  // What fails to arrive is reported by the browser itself, which the other tests forbid.
  test.describe(() => {
    test.use({ noErrors: undefined });

    test('never opened is not on the device, says so offline, and comes with the network', async ({
      context,
      page,
    }) => {
      await page.goto(site.address);
      await keptForOffline(page);
      await expect(page.getByRole('listitem').first()).toBeVisible();
      expect(await onDevice(page)).toEqual([]);

      let failures = 0;
      page.on('console', (message) => {
        failures += message.text().includes('cannot be had now') ? 1 : 0;
      });
      await cutOff(context, site);
      await page.goto(`${site.address}${TOWN}`);

      await expect(page.getByRole('alert')).toContainText(UNAVAILABLE);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Il giro del borgo');
      await page.setViewportSize({ width: 320, height: 700 });
      await expectAccessible(page, 'a book that cannot be had');
      await page.getByRole('button', { name: 'Riprova' }).click();
      // The notice is there all along: the second request has failed only when the app says so.
      // The other order, the network back before that, is the test below.
      await expect.poll(() => failures).toBe(2);
      await expect(page.getByRole('alert')).toContainText(UNAVAILABLE);

      site.down(false);
      await context.setOffline(false);

      await expect(page.getByRole('button', { name: ui.it.start })).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(page.getByText(KEPT)).toBeVisible();
    });

    // The network comes back while a request made without it has not failed yet.
    test('is asked for again when the network returns before the last request has failed', async ({
      page,
    }) => {
      await page.goto(site.address);
      await keptForOffline(page);
      const book = fileOf(BUILD, 'town-walk');
      site.stall(book);
      await page.goto(`${site.address}${TOWN}`);
      await expect.poll(() => site.stalled()).toBeGreaterThan(0);

      // Here the order is the test's: the network is back first, then the request fails.
      site.answer(book);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      site.refuse();

      await expect(page.getByRole('button', { name: ui.it.start })).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
    });

    test('with a picture still on its way does not hold back a new version', async ({ page }) => {
      const next = process.env.BIVIO_NEXT_BUILD as string;
      const picture = allOf(BUILD, 'town-walk').find((path) =>
        path.startsWith('assets/'),
      ) as string;
      await page.goto(site.address);
      await keptForOffline(page);
      site.stall(picture);
      await page.goto(`${site.address}${TOWN}`);
      await expect.poll(() => site.stalled()).toBeGreaterThan(0);
      // What is asked from now on is answered: the request made so far stays open.
      site.answer(picture);

      site.publish(next);
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await expect(page.getByText(/nuova versione/)).toBeVisible();
      await page.getByRole('button', { name: 'Ricarica' }).click();

      // Well within the time after which the request would be given up by itself.
      await expect(page.locator('html')).toHaveAttribute('data-build', 'next', { timeout: 15_000 });
    });

    test('whose new version does not arrive is read as it was, with its pictures', async ({
      context,
      page,
    }) => {
      const next = process.env.BIVIO_NEXT_BUILD as string;
      await openBook(page, site, TOWN);
      await keptForOffline(page);
      await page.getByRole('button', { name: ui.it.start }).click();
      await expect(page.getByRole('article')).toBeVisible();

      site.publish(next);
      site.lose(fileOf(next, 'town-walk'));
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await expect(page.getByText(/nuova versione/)).toBeVisible();
      await cutOff(context, site);
      await page.getByRole('button', { name: 'Ricarica' }).click();

      await expect(page.locator('html')).toHaveAttribute('data-build', 'next');
      await expect(page.getByRole('article')).toContainText('La piazza è tranquilla.');
      expect(await onDevice(page)).toEqual(allOf(BUILD, 'town-walk'));
    });
  });

  test('opened once is kept with its pictures, and nothing else is', async ({ page }) => {
    await page.goto(site.address);
    await keptForOffline(page);

    await openBook(page, site, ABOUT);

    const kept = await onDevice(page);
    expect(kept).toContain(fileOf(BUILD, 'glasshouse-night'));
    expect(kept.filter((path) => path.startsWith('books/'))).toHaveLength(1);
    expect(kept.filter((path) => path.startsWith('assets/img/')).length).toBeGreaterThan(2);
  });

  test('that changes in a new version is changed whole, also for a reader mid-way and offline', async ({
    context,
    page,
  }) => {
    const next = process.env.BIVIO_NEXT_BUILD as string;
    const [before, after] = [fileOf(BUILD, 'town-walk'), fileOf(next, 'town-walk')];
    expect(after).not.toBe(before);
    await openBook(page, site, TOWN);
    await keptForOffline(page);
    await page.getByRole('button', { name: ui.it.start }).click();
    await page.getByRole('button', { name: 'Vai al forno' }).click();
    await page.getByRole('button', { name: 'Torna in piazza' }).click();
    await expect(page.getByRole('article')).toContainText('La piazza è tranquilla.');
    const other = await context.newPage();
    await other.goto(site.address);
    await expect(other.getByRole('listitem').first()).toBeVisible();

    site.publish(next);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.getByText(/nuova versione/)).toBeVisible();
    // Both versions are there until the reader takes the new one; the page reads the old.
    expect(await onDevice(page)).toEqual(expect.arrayContaining([before, after]));
    await expect(page.getByRole('article')).toContainText('La piazza è tranquilla.');

    await cutOff(context, site);
    await page.getByRole('button', { name: 'Ricarica' }).click();

    await expect(page.locator('html')).toHaveAttribute('data-build', 'next');
    await expect(page.getByRole('article')).toContainText('La piazza è animata.');
    await expect.poll(() => onDevice(page)).toEqual(allOf(next, 'town-walk'));
    await expect(other.getByRole('alert')).toContainText('Bivio è stato aggiornato');
    await other.getByRole('button', { name: 'Ricarica' }).click();
    await expect(other.getByRole('listitem').first()).toBeVisible();
    await other.goto(`${site.address}?seed=5${TOWN}/read`);
    await expect(other.getByRole('article')).toContainText('La piazza è animata.');
  });

  test('already kept is read with no network, pictures included', async ({ context, page }) => {
    await openBook(page, site, ABOUT);
    await keptForOffline(page);
    await cutOff(context, site);
    await page.reload();

    await expect(page.getByText(KEPT)).toBeVisible();
    await expectDrawn(page.locator('img.cover'));
    await page.getByRole('button', { name: ui.it.start }).click();
    const reading = new Reading(page, 'it', 5);
    await reading.play('answer:Ada read go');
  });

  test('costs the first visit less than 150 kB of code once compressed', async () => {
    const { gzipSync } = await import('node:zlib');
    const page = readFileSync(join(BUILD, 'index.html'), 'utf8');
    const scripts = [...page.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.js)"/g)];
    expect(scripts.length).toBeGreaterThan(0);
    const bytes = scripts.reduce(
      (sum, [, path]) => sum + gzipSync(readFileSync(join(BUILD, path as string))).length,
      0,
    );
    expect(bytes).toBeLessThan(150_000);
  });

  test('brings neither the page of the opinions nor what counts visits with the first visit', () => {
    const page = readFileSync(join(BUILD, 'index.html'), 'utf8');
    const first = [...page.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.js)"/g)].map(
      ([, path]) => path,
    );
    expect(first.length).toBeGreaterThan(0);
    const code = (paths: readonly string[]) =>
      paths.map((path) => readFileSync(join(BUILD, path), 'utf8')).join('\n');
    const later = readdirSync(join(BUILD, 'assets'))
      .map((name) => `assets/${name}`)
      .filter((path) => path.endsWith('.js') && !first.includes(path));

    // The class of the form, and the name of a count: each is in one place of the app.
    for (const mark of ['opinion-form', 'installed-app']) {
      expect(code(first as string[])).not.toContain(mark);
      expect(code(later)).toContain(mark);
    }
  });
});
