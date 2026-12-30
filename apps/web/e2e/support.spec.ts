/** The page about the app, the invitation to donate and the list of languages, in a browser. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import {
  ABOUT,
  expectAccessible,
  keptForOffline,
  Reading,
  tabTo,
  test,
  TO_THE_BLOOM,
  ui,
} from './fixtures';
import { BUILD, startSite } from './site';

const DONATE = 'https://paypal.me/MircoSolato';

/** Every address asked for that is not of the app. */
function elsewhere(page: Page, origin: () => string): string[] {
  const asked: string[] = [];
  page.context().on('request', (request) => {
    if (!request.url().startsWith(`${origin()}/`)) {
      asked.push(request.url());
    }
  });
  return asked;
}

test('the page about the app is read offline and asks nothing of other sites', async ({
  context,
  page,
}) => {
  const site = await startSite();
  const asked = elsewhere(page, () => site.origin);
  await page.goto(site.address);
  await keptForOffline(page);
  await site.close();
  await context.setOffline(true);
  await page.reload();

  await page.locator('footer').getByRole('link').first().click();

  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(page.getByRole('main').locator('a[href^="http"]').first()).toBeVisible();
  await page.locator('summary').first().click();
  await expect(page.locator('pre').first()).toContainText('GNU AFFERO GENERAL PUBLIC LICENSE');
  expect(asked).toEqual([]);
});

test('the texts of the licences stay out of the code every visit reads, and are kept', () => {
  const assets = readdirSync(join(BUILD, 'assets')).filter((file) => file.endsWith('.js'));
  const page = readFileSync(join(BUILD, 'index.html'), 'utf8');
  const first = assets.filter((file) => page.includes(file));
  const read = (file: string) => readFileSync(join(BUILD, 'assets', file), 'utf8');
  const worker = readFileSync(join(BUILD, 'sw.js'), 'utf8');
  // The one of the AGPL, and a line every text of a licence of the MIT kind has.
  const texts = ['GNU AFFERO GENERAL PUBLIC LICENSE', 'Permission is hereby granted'];

  expect(first.length).toBeGreaterThan(0);
  for (const text of texts) {
    expect(
      first.filter((file) => read(file).includes(text)),
      text,
    ).toEqual([]);
    const holding = assets.filter((file) => read(file).includes(text));
    expect(holding.length, text).toBeGreaterThan(0);
    for (const file of holding) {
      expect(worker).toContain(`assets/${file}`);
    }
  }
});

test('the licences are read offline right after an update', async ({ context, page }) => {
  const site = await startSite();
  try {
    await page.goto(site.address);
    await keptForOffline(page);
    site.publish(process.env.BIVIO_NEXT_BUILD as string);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.getByRole('button', { name: /^(Reload|Ricarica)$/ }).click();
    await expect(page.locator('html')).toHaveAttribute('data-build', 'next');
    await keptForOffline(page);
  } finally {
    await site.close();
  }
  await context.setOffline(true);

  // The texts were never asked for while there was a connection.
  await page.locator('footer').getByRole('link').first().click();

  await page.locator('summary').first().click();
  await expect(page.locator('pre').first()).toContainText('GNU AFFERO GENERAL PUBLIC LICENSE');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} colours, at 320px`, () => {
    test.use({
      colorScheme,
      locale: 'it-IT',
      viewport: { width: 320, height: 700 },
      contextOptions: { reducedMotion: 'reduce' },
    });

    test('about, the list of languages and the invitation are accessible', async ({
      page,
      baseURL,
    }) => {
      const asked = elsewhere(page, () => new URL(baseURL as string).origin);
      await page.goto('./#/about');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      // Something to open, not somewhere to go: the marker of a disclosure, in the colour of text.
      const summaries = page.locator('summary');
      await expect(summaries.nth(1)).toBeVisible();
      const ink = await page.locator('body').evaluate((body) => getComputedStyle(body).color);
      for (const summary of await summaries.all()) {
        await expect(summary).toHaveCSS('display', 'list-item');
        await expect(summary).toHaveCSS('list-style-type', /disclosure-closed/);
        await expect(summary).toHaveCSS('color', ink);
        expect((await summary.boundingBox())?.height).toBeGreaterThanOrEqual(44);
        await summary.click();
        await expect(summary).toHaveCSS('list-style-type', /disclosure-open/);
      }
      await expectAccessible(page, 'about, with every licence open');

      await page.goto('./');
      await expectAccessible(page, 'library');
      await page.locator('.language').getByRole('combobox').click();
      await expect(page.getByRole('listbox')).toBeInViewport({ ratio: 1 });
      await expectAccessible(page, 'list of languages');
      await page.keyboard.press('Escape');

      await page.goto(`./?seed=5${ABOUT}`);
      await page.getByRole('button', { name: ui.it.start }).click();
      const reading = new Reading(page, 'it', 5);
      await reading.play(TO_THE_BLOOM);
      const invite = page.getByRole('region', { name: 'Sostieni bivio' });
      await expect(invite.getByRole('link', { name: 'Dona' })).toHaveAttribute('href', DONATE);
      await expectAccessible(page, 'ending with the invitation');
      // Following the page of the ending, the keyboard reaches every part of it.
      await tabTo(page, invite.getByRole('button', { name: 'Non mostrare più' }));
      await page.keyboard.press('Enter');
      await expect(invite).toHaveCount(0);
      await expect(reading.article).toBeFocused();
      expect(asked).toEqual([]);
    });
  });
}

test.describe('the list of languages', () => {
  test.use({ locale: 'it-IT' });

  test('is used with the keyboard alone, and shows what is chosen after a reload', async ({
    page,
  }) => {
    await page.goto('./');
    const control = page.locator('.language').getByRole('combobox');
    await tabTo(page, control);

    await page.keyboard.press('Enter');
    await page.keyboard.press('Home');
    await page.keyboard.press('Enter');

    await expect(control).toBeFocused();
    await expect(page.getByRole('listbox')).toHaveCount(0);
    const chosen = await control.innerText();
    const lang = await page.locator('html').getAttribute('lang');
    await page.reload();
    await expect(page.locator('.language').getByRole('combobox')).toHaveText(chosen);
    await expect(page.locator('html')).toHaveAttribute('lang', lang as string);
  });
});

test.describe('the invitation to donate and the notice of a new version', () => {
  test.use({ locale: 'it-IT', viewport: { width: 320, height: 640 } });

  // The height of the notice depends on the fonts of the device, and rarely is a whole number of
  // pixels: every fraction is tried, so that the result does not depend on the machine.
  for (const fraction of [0, 0.2, 0.4, 0.6, 0.8]) {
    test(`leave no control of the ending hidden from the keyboard, ${fraction}px over`, async ({
      page,
    }) => {
      const site = await startSite();
      try {
        await page.goto(`${site.address}?seed=5${ABOUT}`);
        await keptForOffline(page);
        await page.getByRole('button', { name: ui.it.start }).click();
        await new Reading(page, 'it', 5).play(TO_THE_BLOOM);
        await expect(page.getByRole('region', { name: 'Sostieni bivio' })).toBeVisible();
        // Before the notice appears, so that it is measured as it will be.
        await page.addStyleTag({
          content: `.update .notice { padding-block-end: calc(1rem + ${fraction}px); }`,
        });
        site.publish(process.env.BIVIO_NEXT_BUILD as string);
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect(page.getByText(/nuova versione/)).toBeVisible();

        const covered: string[] = [];
        let reached = 0;
        // Where the page stops after a key depends on where it starts and how tall the window is.
        for (const height of [640, 653, 667, 680, 694]) {
          await page.setViewportSize({ width: 320, height });
          await page.evaluate(() => window.scrollTo(0, 0));
          await page.getByRole('article').focus();
          for (let press = 0; press < 8; press += 1) {
            await page.keyboard.press('Tab');
            const under = await page.evaluate(() => {
              const focused = document.activeElement;
              const panel = document.querySelector('.update');
              if (!focused?.closest('.support') || !panel) {
                return null;
              }
              // The control and the ring that shows it has the focus: all of it above the notice.
              const { outlineWidth, outlineOffset } = getComputedStyle(focused);
              const ring = parseFloat(outlineWidth) + parseFloat(outlineOffset);
              const below =
                focused.getBoundingClientRect().bottom + ring - panel.getBoundingClientRect().top;
              return below > 0 ? `${focused.textContent} by ${below.toFixed(2)}px` : '';
            });
            if (under !== null) {
              reached += 1;
              if (under) {
                covered.push(under);
              }
            }
          }
        }
        expect(reached).toBe(15);
        expect(covered).toEqual([]);
      } finally {
        await site.close();
      }
    });
  }
});
