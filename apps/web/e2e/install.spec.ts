import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from '@playwright/test';
import { expectAccessible, keptForOffline, test } from './fixtures';
import { startSite } from './site';

interface ManifestIcon {
  src: string;
  sizes: string;
  purpose: string;
}

for (const base of ['/bivio/', '/']) {
  // What the browser itself checks before offering to install. It refuses private windows, which
  // the pages of the other tests are.
  test(`meets the browser's criteria for installing, served from ${base}`, async ({
    playwright,
    channel,
  }) => {
    const site = await startSite(base);
    const profile = await mkdtemp(join(tmpdir(), 'bivio-profile-'));
    const context = await playwright.chromium.launchPersistentContext(profile, {
      // Without a channel, Playwright runs a reduced browser that may not judge this.
      channel: channel ?? 'chromium',
    });
    try {
      const page = context.pages()[0] ?? (await context.newPage());
      await page.goto(site.address);
      await keptForOffline(page);
      const browser = await context.newCDPSession(page);

      const found = await browser.send('Page.getAppManifest');
      expect(found.errors).toEqual([]);
      expect(found.url).toBe(`${site.address}manifest.webmanifest`);
      const manifest = JSON.parse(found.data as string) as {
        name: string;
        display: string;
        start_url: string;
        scope: string;
        icons: ManifestIcon[];
      };
      expect(manifest.display).toBe('standalone');
      expect(new URL(manifest.start_url, found.url).href).toBe(site.address);
      expect(new URL(manifest.scope, found.url).href).toBe(site.address);
      const worker = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope);
      expect(worker).toBe(site.address);

      const { installabilityErrors } = await browser.send('Page.getInstallabilityErrors');
      expect(installabilityErrors).toEqual([]);

      expect(manifest.icons.some(({ purpose }) => purpose === 'maskable')).toBe(true);
      const touch = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
      const icons = [...manifest.icons, { src: touch as string, sizes: '180x180' }];
      for (const { src, sizes } of icons) {
        const size = await page.evaluate(async (address) => {
          const image = new Image();
          image.src = address;
          await image.decode();
          return `${image.naturalWidth}x${image.naturalHeight}`;
        }, src);
        expect(size, src).toBe(sizes);
      }
    } finally {
      await context.close();
      await site.close();
      await rm(profile, { recursive: true, force: true, maxRetries: 5 });
    }
  });
}

test.describe('the invitation to install', () => {
  test.use({ locale: 'it-IT', viewport: { width: 320, height: 700 } });

  test('appears when the browser can install and opens its dialog', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('listitem').first()).toBeVisible();

    // Automated browsers do not offer to install by themselves.
    await page.evaluate(() => {
      const offer = new Event('beforeinstallprompt', { cancelable: true });
      Object.assign(offer, {
        prompt: async () => document.documentElement.setAttribute('data-asked', ''),
      });
      window.dispatchEvent(offer);
    });
    await expectAccessible(page, 'library with the invitation');
    await page.getByRole('button', { name: 'Installa' }).click();

    await expect(page.locator('html')).toHaveAttribute('data-asked', '');
    await expect(page.getByRole('button', { name: 'Installa' })).toHaveCount(0);
  });

  test.describe('on an iPhone', () => {
    test.use({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    });

    test('says how, and stays away once dismissed', async ({ page }) => {
      await page.goto('./');
      const how = page.getByText(/Aggiungi alla schermata Home/);
      await expect(how).toBeVisible();
      await expectAccessible(page, 'library with the instructions');

      await page.getByRole('button', { name: 'Non ora' }).click();
      await page.reload();

      await expect(page.getByRole('listitem').first()).toBeVisible();
      await expect(how).toHaveCount(0);
    });
  });
});
