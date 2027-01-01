import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect } from '@playwright/test';
import {
  ABOUT,
  bookEntry,
  expectDrawn,
  keptForOffline,
  Reading,
  test,
  TO_THE_BLOOM,
  ui,
} from './fixtures';
import { BUILD, startSite } from './site';

const files = (folder: string): string[] =>
  readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });

test('the whole app is kept at once, and no book nor any picture of one', () => {
  const worker = readFileSync(join(BUILD, 'sw.js'), 'utf8');
  const kept = [...worker.matchAll(/"url":"([^"]+)"/g)].map(([, url]) => url as string);
  const built = files(BUILD)
    .map((path) => relative(BUILD, path).replaceAll('\\', '/'))
    // The worker itself, and what is for the server: the page for missing files and the headers.
    .filter((path) => !['sw.js', '404.html', '_headers'].includes(path))
    // What is for search engines.
    .filter((path) => !['robots.txt', 'sitemap.xml'].includes(path))
    // What the server gives by itself, or to its administrator alone.
    .filter((path) => !path.startsWith('new-books/'))
    // The page of moderation, for the author alone.
    .filter((path) => path !== 'moderation.html' && !path.startsWith('assets/moderation-'))
    // The books, kept one by one as they are opened.
    .filter((path) => !path.startsWith('books/') && !path.startsWith('assets/img/'));
  expect(readdirSync(BUILD)).toEqual(expect.arrayContaining(['404.html', '_headers']));

  expect(new Set(kept)).toEqual(new Set(built));
  // A picture is named after its content, not after what it shows.
  const pictures = files(join(BUILD, 'assets', 'img'));
  expect(pictures.length).toBeGreaterThan(0);
  for (const picture of pictures) {
    expect(relative(BUILD, picture).replaceAll('\\', '/')).toMatch(
      /^assets\/img\/[\w-]{12}\.(svg|png|jpe?g|webp)$/,
    );
  }
});

test('a file that was once answered as missing does not stop the app being kept', async ({
  context,
  page,
}) => {
  const site = await startSite();
  const font = files(BUILD)
    .map((path) => relative(BUILD, path).replaceAll('\\', '/'))
    .find((path) => path.endsWith('.woff2') && path.includes('vietnamese')) as string;
  try {
    // The browser is told, once, that a file of the app is not there, and may remember it.
    site.lose(font);
    const before = await context.newPage();
    await before.goto(`${site.address}favicon.svg`);
    const status = await before.evaluate(async (file) => (await fetch(file)).status, font);
    expect(status).toBe(404);
    await before.close();
    site.find(font);

    await page.goto(site.address);

    await keptForOffline(page);
  } finally {
    await site.close();
  }
});

test.describe('without a connection', () => {
  test.use({ locale: 'it-IT' });

  test('books opened once are read to the end with no server and no network', async ({
    context,
    page,
  }) => {
    const site = await startSite();
    const elsewhere: string[] = [];
    context.on('request', (request) => {
      if (!request.url().startsWith(`${site.origin}/`)) {
        elsewhere.push(request.url());
      }
    });
    await page.goto(`${site.address}?seed=5`);
    await keptForOffline(page);
    const links = page.getByRole('listitem').getByRole('link');
    await expect(links.first()).toBeVisible();
    const addresses = await links.evaluateAll((all) => all.map((a) => a.getAttribute('href')));
    for (const address of addresses) {
      await page.goto(`${site.address}?seed=5${address}`);
      await expect(page.getByText(/Questo libro è su questo dispositivo/)).toBeVisible();
    }
    await page.goto(`${site.address}?seed=5`);

    await site.close();
    await context.setOffline(true);
    await page.reload();

    // The library, then the page of every book in it, however many they are.
    await expect(links.first()).toBeVisible();
    for (const cover of await page.getByRole('listitem').locator('img').all()) {
      await expectDrawn(cover);
    }
    for (const address of addresses) {
      await page.goto(`${site.address}?seed=5${address}`);
      await expect(page.getByRole('button', { name: ui.it.start })).toBeVisible();
      for (const cover of await page.locator('img.cover').all()) {
        await expectDrawn(cover);
      }
    }

    await page.goto(`${site.address}?seed=5${ABOUT}`);
    await page.getByRole('button', { name: ui.it.start }).click();
    const reading = new Reading(page, 'it', 5);
    const scenes = new Set<string>();
    for (const move of TO_THE_BLOOM.split(' ')) {
      await reading.play(move);
      const pictures = page.locator('img');
      // Only the picture of the page being read is in the document.
      const count = await pictures.count();
      expect(count).toBeLessThanOrEqual(1);
      if (count === 1) {
        await expectDrawn(pictures);
        scenes.add((await pictures.getAttribute('src')) as string);
      }
    }
    await expect(page.getByText(reading.ending, { exact: false }).last()).toBeVisible();
    expect(scenes.size).toBeGreaterThan(2);

    const fonts = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...document.fonts].filter((font) => font.status === 'loaded').length;
    });
    expect(fonts).toBeGreaterThan(0);
    expect(elsewhere).toEqual([]);

    await page.getByRole('link', { name: 'Libreria' }).first().click();
    await expect(bookEntry(page, 'it')).toBeVisible();
  });
});
