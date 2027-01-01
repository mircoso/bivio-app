/**
 * What a search engine finds: the page of a book as it is served, and the app it becomes. It uses the
 * book that the public copy of the code has too.
 */
import { expect } from '@playwright/test';
import { test } from './fixtures';

const BOOK = 'libro-glasshouse-night';

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the page of a book says what the book is', async ({ page }) => {
    await page.goto(BOOK);

    await expect(page).toHaveTitle('La notte della serra — libro gioco | Bivio');
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /serra/);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `https://bivio.mircoso.com/${BOOK}`,
    );
    await expect(page.locator('link[hreflang="en"]')).toHaveAttribute(
      'href',
      `https://bivio.mircoso.com/${BOOK}-en`,
    );
    const data = await page.locator('script[type="application/ld+json"]').textContent();
    expect(JSON.parse(data as string)).toMatchObject({ '@type': 'Book', inLanguage: 'it' });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('La notte della serra');
  });

  test('the home page leads to the books, and crawlers are told where to go', async ({
    page,
    request,
  }) => {
    await page.goto('./');

    await expect(page).toHaveTitle(/^Bivio — libri gioco/);
    await expect(page.locator(`a[href="./${BOOK}"]`)).toBeVisible();

    const robots = await request.get('robots.txt');
    expect(await robots.text()).toContain('Sitemap: https://bivio.mircoso.com/sitemap.xml');
    const map = await request.get('sitemap.xml');
    expect(await map.text()).toContain(`<loc>https://bivio.mircoso.com/${BOOK}</loc>`);
  });
});

test('the page of a book is the app at that book, with and without the network', async ({
  context,
  page,
}) => {
  await page.goto(BOOK);
  const title = page.getByRole('heading', { level: 1, name: 'La notte della serra' });
  await expect(title).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/${BOOK}#/book/glasshouse-night$`));
  // The title a search engine reads is the one after the app has run.
  await expect(page).toHaveTitle('La notte della serra — libro gioco | Bivio');

  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.goto(`${BOOK}-en`);
  await expect(page.getByRole('heading', { level: 1, name: 'The Glasshouse Night' })).toBeVisible();
  await expect(page).toHaveTitle('The Glasshouse Night — gamebook | Bivio');
  // While the book is being read, the tab bears its name alone.
  await page.goto(`${BOOK}-en#/book/glasshouse-night/read`);
  await expect(page).toHaveTitle('The Glasshouse Night');

  await page.goto('./');
  await expect(page).toHaveTitle(/^Bivio/);
  await page.goto(BOOK);
  await expect(title).toBeVisible();
});
