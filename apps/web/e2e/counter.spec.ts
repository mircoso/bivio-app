/**
 * The count of visits in a browser: the one request the app makes of another site on its own, and
 * only where the counter is switched on. The test build counts where a test says so in the page.
 */
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { ABOUT, keptForOffline, Reading, test, TO_THE_BLOOM, ui } from './fixtures';

const ENDPOINT = 'https://counter.bivio.test/count';
const DONATE = 'https://paypal.me/MircoSolato';
/** A picture of one point, which a counter answers with. */
const PICTURE = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

test.use({ locale: 'it-IT' });

/**
 * A browser that says nothing against being counted: the one of the machine may ask not to be
 * tracked, and every test must be silent, or not, for its own reason.
 */
test.beforeEach(({ context }) =>
  context.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'doNotTrack', { get: () => null });
  }),
);

/** Every address asked for that is not of the app. */
async function elsewhere(context: BrowserContext, baseURL: string | undefined): Promise<string[]> {
  const origin = new URL(baseURL as string).origin;
  const asked: string[] = [];
  context.on('request', (request) => {
    if (!request.url().startsWith(`${origin}/`)) {
      asked.push(request.url());
    }
  });
  // Nothing of the tests leaves the machine.
  await context.route('https://paypal.me/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>pay</title>' }),
  );
  await context.route(`${ENDPOINT}*`, (route) =>
    route.fulfill({ contentType: 'image/gif', body: PICTURE }),
  );
  return asked;
}

/** Makes this copy the official site, with a counter to ask. */
async function countingOn(context: BrowserContext): Promise<void> {
  await context.addInitScript((endpoint) => {
    Object.assign(window, {
      bivioTestCounter: { endpoint, officialHosts: [window.location.hostname] },
    });
  }, ENDPOINT);
}

const counts = (asked: string[]) =>
  asked
    .filter((address) => address.startsWith(`${ENDPOINT}?`))
    .map((address) => new URL(address).searchParams);
const names = (asked: string[]) => counts(asked).map((params) => params.get('p'));

const installed = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));

/** Opens a book, reads it to an ending, uses the link to donate and has the app installed. */
async function aWholeVisit(page: Page): Promise<void> {
  await page.goto('./?seed=5');
  await keptForOffline(page);
  await page.goto(`./?seed=5${ABOUT}`);
  await page.getByRole('button', { name: ui.it.start }).click();
  await new Reading(page, 'it', 5).play(TO_THE_BLOOM);
  const invite = page.getByRole('region', { name: 'Sostieni bivio' });
  const opened = page.waitForEvent('popup');
  await invite.getByRole('link', { name: 'Dona' }).click();
  await (await opened).close();
  await installed(page);
}

test('the build asks nothing of other sites on its own', async ({ context, page, baseURL }) => {
  const asked = await elsewhere(context, baseURL);

  await aWholeVisit(page);

  // The reader has followed the link to donate: nothing else.
  expect(asked).toEqual([DONATE]);
});

test('switched on, asks the counter and nothing else, and says only what is listed', async ({
  context,
  page,
  baseURL,
}) => {
  const asked = await elsewhere(context, baseURL);
  await countingOn(context);

  await aWholeVisit(page);

  await expect
    .poll(() => names(asked))
    // One load of the page, one visit: going from screen to screen is not another.
    .toEqual([
      '/bivio/',
      '/bivio/open/glasshouse-night',
      '/bivio/ending/glasshouse-night',
      '/bivio/donate',
      '/bivio/install',
    ]);
  expect(asked.filter((address) => !address.startsWith(`${ENDPOINT}?`))).toEqual([DONATE]);
  for (const params of counts(asked)) {
    expect([...params.keys()].filter((key) => !['p', 't', 'e', 'rnd'].includes(key))).toEqual([]);
  }
  expect(asked.join(' ')).not.toContain('Ada');
});

for (const signal of [
  { name: 'doNotTrack', value: '1' },
  { name: 'globalPrivacyControl', value: true },
]) {
  test(`counts nothing where the browser sends ${signal.name}`, async ({
    context,
    page,
    baseURL,
  }) => {
    const asked = await elsewhere(context, baseURL);
    await countingOn(context);
    await context.addInitScript((said) => {
      Object.defineProperty(Navigator.prototype, said.name, { get: () => said.value });
    }, signal);

    await aWholeVisit(page);
    await page.goto('./#/about');

    await expect(page.getByRole('checkbox', { name: 'Non contare le mie visite' })).toBeDisabled();
    expect(asked).toEqual([DONATE]);
  });
}

test('counts nothing more once the reader says so, on this device', async ({
  context,
  page,
  baseURL,
}) => {
  const asked = await elsewhere(context, baseURL);
  await countingOn(context);
  await page.goto('./#/about');
  await expect.poll(() => names(asked)).toEqual(['/bivio/']);

  await page.getByRole('checkbox', { name: 'Non contare le mie visite' }).check();
  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Non contare le mie visite' })).toBeChecked();
  await page.goto(`./${ABOUT}`);
  await expect(page.getByRole('button', { name: ui.it.start })).toBeVisible();
  await installed(page);

  expect(names(asked)).toEqual(['/bivio/']);
});

test('keeps nothing to be sent later, with no network', async ({ context, page, baseURL }) => {
  const asked = await elsewhere(context, baseURL);
  await countingOn(context);
  await page.goto('./');
  await keptForOffline(page);
  await expect.poll(() => names(asked)).toEqual(['/bivio/']);

  await context.setOffline(true);
  await installed(page);
  await context.setOffline(false);
  await page.getByRole('link', { name: 'Informazioni' }).click();
  await page.getByRole('link', { name: 'Dona' }).click();

  await expect.poll(() => names(asked)).toEqual(['/bivio/', '/bivio/donate']);
});
