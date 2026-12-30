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
    return (await cache.keys())
      .map(({ url }) => new URL(url).pathname.slice(pathname.length))
      .filter((path) => path !== 'books/.carried')
      .sort();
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

      await cutOff(context, site);
      await page.goto(`${site.address}${TOWN}`);

      await expect(page.getByRole('alert')).toContainText(UNAVAILABLE);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Il giro del borgo');
      await page.setViewportSize({ width: 320, height: 700 });
      await expectAccessible(page, 'a book that cannot be had');
      await page.getByRole('button', { name: 'Riprova' }).click();
      await expect(page.getByRole('alert')).toContainText(UNAVAILABLE);

      site.down(false);
      await context.setOffline(false);

      await expect(page.getByRole('button', { name: ui.it.start })).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
      await expect(page.getByText(KEPT)).toBeVisible();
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
    await expect(other.getByRole('alert')).toContainText('bivio è stato aggiornato');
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
});
