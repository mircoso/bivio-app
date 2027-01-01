/** A browser that lets no site keep anything: the books must still open and be read. */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { ABOUT, Reading, ui, readTheQuestion } from './fixtures';
import { startSite } from './site';

async function readsWithoutSaving(page: Page, address: string) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${address}?seed=5`);
  await expect(page.getByRole('listitem').first()).toBeVisible();

  await page.goto(`${address}?seed=5${ABOUT}`);
  await page.getByRole('button', { name: ui.it.start }).click();
  const reading = new Reading(page, 'it', 5);
  await reading.play('answer:Ada read go');

  await expect(page.getByText(/I progressi non vengono salvati/)).toBeVisible();

  // The saves say why none can be made, and the map is drawn all the same.
  await page.getByRole('button', { name: 'Salvataggi' }).click();
  await expect(page.getByRole('dialog')).toContainText('non si possono fare salvataggi');
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Chiudi', exact: true }).click();
  await page.getByRole('button', { name: 'Mappa' }).click();
  await expect(page.getByRole('dialog').getByRole('listitem').first()).toBeAttached();
  await page.getByRole('button', { name: 'Chiudi', exact: true }).click();

  // With nothing kept there is nothing to protect: a start from nothing is made in the page.
  await page.getByRole('button', { name: ui.it.restart, exact: true }).click();
  await readTheQuestion(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Ricomincia da zero' }).click();
  await new Reading(page, 'it', 5).expectPage();
  await expect(page.getByText(/Non è stato possibile dimenticare/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Mappa' }).click();
  await expect(page.getByRole('dialog')).not.toContainText('partita precedente');
  expect(errors).toEqual([]);
}

test.use({ locale: 'it-IT' });

test('the app opens where reading any storage throws', async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    const forbidden = () => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    };
    for (const name of ['localStorage', 'sessionStorage', 'indexedDB', 'caches']) {
      Object.defineProperty(window, name, { configurable: true, get: forbidden });
    }
    Object.defineProperty(Navigator.prototype, 'serviceWorker', {
      configurable: true,
      get: forbidden,
    });
  });

  await readsWithoutSaving(page, baseURL as string);
});

test('the app opens where the browser is set to block the data of sites', async ({
  playwright,
  channel,
}) => {
  const site = await startSite();
  const profile = await mkdtemp(join(tmpdir(), 'bivio-blocked-'));
  // The setting a reader changes in the browser: block all cookies and site data.
  await mkdir(join(profile, 'Default'));
  await writeFile(
    join(profile, 'Default', 'Preferences'),
    JSON.stringify({ profile: { default_content_setting_values: { cookies: 2 } } }),
  );
  const context = await playwright.chromium.launchPersistentContext(profile, {
    channel: channel ?? 'chromium',
    locale: 'it-IT',
  });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(site.address);
    // Makes sure that the setting took: otherwise this would prove nothing.
    const blocked = await page.evaluate(() => {
      try {
        return window.localStorage === null;
      } catch {
        return true;
      }
    });
    expect(blocked).toBe(true);

    await readsWithoutSaving(page, site.address);
  } finally {
    await context.close();
    await site.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});
