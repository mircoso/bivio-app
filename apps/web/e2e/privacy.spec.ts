/** The privacy page: read as it is served, by who has no script, and reached from the app. */
import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { expectAccessible, keptForOffline, test } from './fixtures';

const textsOf = (language: string) =>
  JSON.parse(
    readFileSync(new URL(`../src/locales/${language}.json`, import.meta.url), 'utf8'),
  ) as Record<'visits' | 'privacy' | 'opinions', Record<string, string>>;
const it = textsOf('it');
const en = textsOf('en');

const heading = (page: Page) => page.getByRole('heading', { level: 1, name: 'Privacy' });

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the page says what the counter receives', async ({ page }) => {
    const answer = await page.goto('privacy');

    expect(answer?.status()).toBe(200);
    await expect(heading(page)).toBeVisible();
    await expect(page.getByText(it.visits.what as string)).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      'https://bivio.mircoso.com/privacy',
    );
    // A build for tests has no advert.
    await expect(page.locator('body')).not.toContainText(/Google(?!Counter)|AdSense|pubblicit/i);
    // The opinions are said of where they can be written.
    await expect(page.getByText(it.opinions.notice as string)).toHaveCount(
      process.env.VITE_OPINIONS === 'on' ? 1 : 0,
    );

    await page.getByRole('link', { name: 'English' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByText(en.visits.what as string)).toBeVisible();
  });

  test('the sitemap has it, and the pages read with no script lead to it', async ({
    page,
    request,
  }) => {
    const map = await (await request.get('sitemap.xml')).text();
    expect(map).toContain('<loc>https://bivio.mircoso.com/privacy</loc>');
    expect(map).toContain('<loc>https://bivio.mircoso.com/privacy-en</loc>');

    await page.goto('libro-glasshouse-night');
    await page.getByRole('link', { name: 'Privacy', exact: true }).click();
    await expect(heading(page)).toBeVisible();
  });
});

for (const scheme of ['light', 'dark'] as const) {
  test(`the page is accessible by ${scheme === 'light' ? 'day' : 'night'}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('privacy');
    await expect(heading(page)).toBeVisible();
    await expectAccessible(page, `the privacy page, ${scheme}`);
  });
}

test.describe('from the app', () => {
  test.use({ locale: 'it-IT' });

  test('the page about the app leads to it, with and without the network', async ({
    context,
    page,
  }) => {
    await page.goto('./#/about');
    await page.getByRole('link', { name: it.privacy.link as string }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(heading(page)).toBeVisible();

    await page.getByRole('link', { name: it.privacy.back as string }).click();
    await expect(page.getByRole('link', { name: 'Informazioni' })).toBeVisible();

    // Kept with the app: the worker does not answer with the app in its place.
    await keptForOffline(page);
    await context.setOffline(true);
    await page.goto('privacy');
    await expect(page.getByText(it.visits.what as string)).toBeVisible();
  });
});
