/**
 * The adverts, in a browser. Published they are off; the build for tests switches the adverts of the
 * house on when the address asks for them.
 */
import { expect, type Page } from '@playwright/test';
import { AD_POLICY } from '../build/ads';
import { ADS } from '../src/support/ads';
import {
  ABOUT,
  expectAccessible,
  keptForOffline,
  Reading,
  tabTo,
  test,
  TO_THE_BLOOM,
  ui,
  keepDiscoveries,
  readTheQuestion,
} from './fixtures';
import { startSite } from './site';

const SHORT = '#/book/short-night';
const WITH = '?ads=house';
/** Whatever is committed. */
const WITHOUT = '?ads=none';
/** `build/house-state.ts` switches them on for the whole run, with nothing in the address. */
const RUN_WITH_ADS = process.env.BIVIO_ADS === 'house';
const BEHIND_WORKER = process.env.BIVIO_E2E_WORKER === '1';
const GOOGLE_BUILD = ADS.provider === 'adsense' || process.env.BIVIO_ADS === 'adsense';
/** The library with its books for adults alone: there is no advert even there. */
const GROWN = '#/?age=18';

const slot = (page: Page) => page.locator('.ad-slot');
const advert = (page: Page) => page.locator('.ad-slot').getByRole('region');

/** Every address asked for, to see that none of an advert is. */
function requested(page: Page): string[] {
  const asked: string[] = [];
  page.context().on('request', (request) => void asked.push(request.url()));
  return asked;
}

/** The advert shown needs no more than the room kept for it, and widens nothing. */
async function expectFits(page: Page, size: string, where: string) {
  await page.addStyleTag({ content: `html { font-size: ${size}; }` });
  await expect(advert(page)).toBeVisible();
  const { room, needed } = await page.locator('.ad-room').evaluate((element) => ({
    room: element.clientHeight,
    needed: element.scrollHeight,
  }));
  expect(needed, `${where}: in a room of ${room}px`).toBeLessThanOrEqual(room);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `sideways scrolling: ${where}`).toBeLessThanOrEqual(0);
}

/** To the ending of the short book, which is for adults. */
async function toTheShortEnding(
  page: Page,
  address: string,
  language: 'it' | 'en' = 'it',
  site = './',
) {
  const words = {
    it: { page: 'La porta è chiusa', open: 'Apri la porta', invite: 'Sostieni Bivio' },
    en: { page: 'The door is shut', open: 'Open the door', invite: 'Support Bivio' },
  }[language];
  await page.goto(`${site}${address}${SHORT}`);
  // A game of an earlier visit is taken up again; after an ending the reader is asked how.
  const start = page.getByRole('button', { name: ui[language].start });
  await start.click();
  const keep =
    language === 'it'
      ? keepDiscoveries(page)
      : page.getByRole('button', { name: 'Start again and keep your discoveries' });
  await expect(page.getByRole('article').or(keep)).toBeVisible();
  if (await keep.isVisible()) {
    await readTheQuestion(page);
    await keep.click();
  }
  await expect(page.getByRole('article')).toContainText(words.page);
  // Nothing of it on the pages of a book.
  await expect(slot(page)).toHaveCount(0);
  await page.getByRole('button', { name: words.open, exact: true }).click();
  await expect(page.getByRole('article')).toContainText(/day is breaking|sta facendo giorno/);
}

test.describe('as published, with the adverts off', () => {
  // As committed when that is off, which is how it is published.
  const address = ADS.provider === 'none' && !RUN_WITH_ADS ? '' : WITHOUT;
  test.use({ locale: 'it-IT' });

  test('there is no element of one and nothing is asked for it', async ({ page, baseURL }) => {
    const asked = requested(page);
    const opened = await page.goto(`./${address}${GROWN}`);
    // A build with those of Google has their policy, even where none is shown. Only behind the worker
    // are the headers of the hosting given.
    const policy = opened?.headers()['content-security-policy'];
    expect(policy).toBe(BEHIND_WORKER && GOOGLE_BUILD ? AD_POLICY : undefined);
    await expect(page.locator('.books > li').first()).toBeVisible();
    await expect(slot(page)).toHaveCount(0);
    await toTheShortEnding(page, address);
    await expect(slot(page)).toHaveCount(0);
    await expect(page.getByText('Pubblicità', { exact: true })).toHaveCount(0);
    await page.waitForLoadState('networkidle');

    const { origin } = new URL(baseURL as string);
    expect(asked.filter((url) => !url.startsWith(`${origin}/`))).toEqual([]);
    // The worker keeps every file of the app, asking for each: the page itself asks for none.
    expect(asked.filter((url) => /sw\.js/.test(url)).length).toBeGreaterThan(0);
  });
});

test.describe('a run with the adverts switched on', () => {
  test.skip(!RUN_WITH_ADS, 'for the run of build/house-state.ts');
  test.use({ locale: 'it-IT' });

  test('shows one with nothing in the address', async ({ page }) => {
    test.skip(process.env.BIVIO_ADS === 'adsense', "Google's are on");
    await toTheShortEnding(page, '');
    await expect(advert(page)).toBeVisible();
  });
});

test.describe('with no service worker to ask for every file', () => {
  test.use({ locale: 'it-IT', serviceWorkers: 'block', viewport: { width: 320, height: 700 } });

  test('the code of the advert is asked for only when one is shown', async ({ page }) => {
    const asked = requested(page);
    const code = () => asked.filter((url) => url.includes('/assets/HouseAd-'));
    await toTheShortEnding(page, WITHOUT);
    await page.waitForLoadState('networkidle');
    expect(code()).toEqual([]);

    await toTheShortEnding(page, WITH);
    await expect(advert(page)).toBeVisible();
    expect(code()).toHaveLength(1);
  });

  for (const arrives of [true, false]) {
    test(`nothing moves when the advert ${arrives ? 'arrives' : 'cannot be had'}`, async ({
      page,
    }) => {
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route('**/assets/HouseAd-*.js', async (route) => {
        await held;
        await (arrives ? route.continue() : route.abort());
      });
      // The failure is said in the console as a warning, not as an error.
      if (!arrives) {
        page.removeAllListeners('console');
      }
      await toTheShortEnding(page, WITH);
      await expect(slot(page)).toHaveCount(1);
      // The fonts are in: what is left to arrive is the advert.
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const places = () =>
        page.evaluate(() =>
          [...document.querySelectorAll('.game, .support, .ad-slot')].map((element) => {
            const { top, height } = element.getBoundingClientRect();
            return `${Math.round(top + window.scrollY)} ${Math.round(height)}`;
          }),
        );
      await expect(advert(page)).toHaveCount(0);
      const before = await places();

      release();
      if (arrives) {
        await expect(advert(page)).toBeVisible();
      }
      await page.waitForLoadState('networkidle');

      expect(await places()).toEqual(before);
    });
  }

  for (const { language, locale } of [
    { language: 'it' as const, locale: 'it-IT' },
    { language: 'en' as const, locale: 'en-GB' },
  ]) {
    for (const { width, size } of [
      { width: 320, size: '100%' },
      { width: 320, size: '200%' },
      { width: 1280, size: '100%' },
    ]) {
      test.describe(`${language}, ${width}px, text at ${size}`, () => {
        test.use({ locale, viewport: { width, height: 700 } });

        test('each advert fits in the room kept for it', async ({ page }) => {
          // Every one of them in turn, by the hour the visit began: the books.
          const titles = new Set<string>();
          for (let turn = 0; turn < 10; turn += 1) {
            await page.addInitScript((hour) => {
              Object.defineProperty(performance, 'timeOrigin', {
                configurable: true,
                get: () => hour * 1000,
              });
            }, turn);
            await toTheShortEnding(page, `${WITH}&turn=${turn}`, language);
            await expectFits(page, size, `ending, turn ${turn}`);
            titles.add(await advert(page).getByRole('link').innerText());
          }
          expect(titles.size).toBeGreaterThan(3);
        });
      });
    }
  }
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`adverts in ${colorScheme} colours, at 320px`, () => {
    test.use({
      colorScheme,
      locale: 'it-IT',
      viewport: { width: 320, height: 700 },
      contextOptions: { reducedMotion: 'reduce' },
    });

    test('one at a grown-up ending, accessible, and none in the library', async ({
      page,
      baseURL,
    }) => {
      const asked = requested(page);
      await page.goto(`./${WITH}${GROWN}`);
      await expect(page.locator('.books > li').first()).toBeVisible();
      await expect(slot(page)).toHaveCount(0);

      await toTheShortEnding(page, WITH);
      await expect(advert(page)).toBeVisible();
      await expect(slot(page)).toHaveCount(1);
      await expectAccessible(page, 'ending with an advert');
      await expect(advert(page).getByText('Pubblicità', { exact: true })).toBeVisible();
      await tabTo(page, advert(page).getByRole('link', { name: /^Pubblicità: / }));
      const { origin } = new URL(baseURL as string);
      expect(asked.filter((url) => !url.startsWith(`${origin}/`))).toEqual([]);

      await page.goto(`./${WITH}#/about`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(slot(page)).toHaveCount(0);
    });
  });
}

test.describe('adverts and children', () => {
  test.use({ locale: 'it-IT' });

  test('none after a book that is not for adults, nor in the library', async ({ page }) => {
    await page.goto(`./${WITH}&seed=5${ABOUT}`);
    await page.getByRole('button', { name: ui.it.start }).click();
    await new Reading(page, 'it', 5).play(TO_THE_BLOOM);
    await expect(page.getByRole('region', { name: 'Sostieni Bivio' })).toBeVisible();
    await expect(slot(page)).toHaveCount(0);

    await page.goto(`./${WITH}#/`);
    await expect(page.locator('.books > li').first()).toBeVisible();
    await expect(slot(page)).toHaveCount(0);
    const age = page.getByRole('combobox', { name: 'Età di chi legge' });
    for (const from of ['18', '14', '3']) {
      await age.selectOption(from);
      await expect(page.locator('.books > li').first()).toBeVisible();
      await expect(slot(page)).toHaveCount(0);
    }
  });
});

test.describe('adverts with no network', () => {
  test.use({ locale: 'it-IT', viewport: { width: 390, height: 700 } });

  test('nothing moves when it drops, and a screen drawn without it has no place', async ({
    context,
    page,
  }) => {
    const site = await startSite();
    await page.goto(`${site.address}${WITH}${SHORT}`);
    await keptForOffline(page);
    await toTheShortEnding(page, WITH, 'it', site.address);
    await expect(advert(page)).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.evaluate(() => window.scrollTo(0, 100));
    const places = () =>
      page.evaluate(() => ({
        scrolled: window.scrollY,
        entries: [...document.querySelectorAll('.game, .support, .ad-slot')].map((element) => {
          const { top, height } = element.getBoundingClientRect();
          return `${Math.round(top)} ${Math.round(height)}`;
        }),
      }));
    const before = await places();

    await site.close();
    await context.setOffline(true);

    await expect(advert(page)).toBeHidden();
    expect(await places()).toEqual(before);

    await toTheShortEnding(page, WITH, 'it', site.address);
    await expect(slot(page)).toHaveCount(0);
  });
});
