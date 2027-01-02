/**
 * The adverts of Google, in a browser. What Google would send is made up here: nothing of a test
 * reaches it, and the browser could not find it if it tried (see the configuration).
 */
import { expect, type Page, type Request, type Route } from '@playwright/test';
import {
  ABOUT,
  expectAccessible,
  keepDiscoveries,
  keptForOffline,
  readTheQuestion,
  test,
  ui,
} from './fixtures';
import { AD_SLOT } from '../src/support/ads';
import { startSite } from './site';

const BEHIND_WORKER = process.env.BIVIO_E2E_WORKER === '1';
const WITH = '?ads=adsense';
const SHORT = '#/book/short-night';
const SCRIPT = 'https://pagead2.googlesyndication.com/**';
const OF_GOOGLE = /^https:\/\/[^/]*(google|doubleclick)[^/]*\//;

const unit = (page: Page) => page.locator('.ad-unit');
const shown = (page: Page) => unit(page).locator('ins[data-ad-status="filled"]');

/** What the app counts on: the units are filled in order, each asked for once. */
const MADE_UP = `(() => {
  const fc = (window.googlefc = window.googlefc || {});
  fc.showRevocationMessage = () => (document.documentElement.dataset.askedAgain = 'yes');
  const run = (call) => call.CONSENT_API_READY();
  const queued = fc.callbackQueue || [];
  fc.callbackQueue = { push: run };
  queued.forEach(run);
  const fill = () => {
    const unit = document.querySelector('ins.adsbygoogle:not([data-ad-status])');
    if (!unit) throw new Error('No unit to fill');
    const { width, height } = unit.getBoundingClientRect();
    const frame = document.createElement('iframe');
    Object.assign(frame, { title: 'Ad', src: 'https://googleads.g.doubleclick.net/made-up' });
    frame.style.cssText = 'border:0;width:' + width + 'px;height:' + height + 'px';
    unit.append(frame);
    unit.dataset.adStatus = 'filled';
  };
  const asked = window.adsbygoogle || [];
  window.adsbygoogle = { push: fill };
  asked.forEach(fill);
  // As the real one does, which a policy has to let it do.
  const inline = document.createElement('script');
  inline.textContent = "document.documentElement.dataset.inline = eval('1 + 1')";
  document.head.append(inline);
})();`;

/** Answers in Google's place; the script waits for `release`, when it is given. */
async function madeUp(page: Page, release: Promise<void> = Promise.resolve()) {
  await page.context().route(SCRIPT, async (route) => {
    await release;
    await route.fulfill({
      contentType: 'text/javascript',
      headers: { 'access-control-allow-origin': '*' },
      body: MADE_UP,
    });
  });
  // Behind the worker it is the switch itself that says they are on.
  if (!BEHIND_WORKER) {
    await switchOf(page);
  }
  await page.context().route('https://googleads.g.doubleclick.net/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html lang="en"><title>Ad</title><p>Ad</p></html>',
    }),
  );
}

type Answer = 'on' | 'off' | ((route: Route) => Promise<void>);

/** In place of what the server of the app says of the switch: the test turns it, and counts. */
async function switchOf(page: Page, says: Answer = 'on') {
  const author = { says, asked: [] as Request[] };
  await page.context().route('**/api/adverts', (route) => {
    author.asked.push(route.request());
    return typeof author.says === 'string'
      ? route.fulfill({ json: { adverts: author.says } })
      : author.says(route);
  });
  return author;
}

function askedOfGoogle(page: Page): string[] {
  const asked: string[] = [];
  page.context().on('request', (request) => {
    if (OF_GOOGLE.test(request.url())) {
      asked.push(request.url());
    }
  });
  return asked;
}

async function openBook(page: Page, address: string, book = SHORT, site = './') {
  await page.goto(`${site}${address}${book}`);
  await expect(page.getByRole('button', { name: ui.it.start })).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** Starts the book from its page. After an ending the reader is asked how. */
async function start(page: Page) {
  await page.getByRole('button', { name: ui.it.start }).click();
  await expect(page.getByRole('article').or(keepDiscoveries(page))).toBeVisible();
  if (await keepDiscoveries(page).isVisible()) {
    await readTheQuestion(page);
    await keepDiscoveries(page).click();
  }
  await expect(page.getByRole('article')).toContainText('La porta è chiusa');
}

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

/** From the door, which is the first page, to the hour that is asked for: the page after it. */
async function toTheHour(page: Page, hour: number) {
  await press(page, 'Aspetta ancora');
  for (let passed = 1; passed < hour; passed += 1) {
    await press(page, 'Aspetta l’ora dopo');
  }
  await expect(page.getByRole('article')).toContainText(
    ['È l’una', 'Sono le due', 'Sono le tre', 'Sono le quattro', 'Sono le cinque'][
      hour - 1
    ] as string,
  );
}

/** Where everything of a screen is, from the top of the page. */
const places = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('main h1, main p, main button, main a, .ad-unit')]
      .filter((element) => !element.closest('ins'))
      .map((element) => {
        const { top, left, width, height } = element.getBoundingClientRect();
        return [top + window.scrollY, left, width, height].map(Math.round).join(' ');
      }),
  );

/** How far the advert is from the nearest thing to press, in pixels. */
const distance = (page: Page) =>
  page.evaluate(() => {
    const advert = document.querySelector('.ad-unit ins')?.getBoundingClientRect() as DOMRect;
    const apart = (a1: number, a2: number, b1: number, b2: number) => Math.max(0, b1 - a2, a1 - b2);
    return Math.min(
      ...[...document.querySelectorAll('button, a, select, summary')]
        .filter((one) => !one.closest('ins') && one.getClientRects().length > 0)
        .map((one) => {
          const { left, right, top, bottom } = one.getBoundingClientRect();
          return Math.hypot(
            apart(left, right, advert.left, advert.right),
            apart(top, bottom, advert.top, advert.bottom),
          );
        }),
    );
  });

/** What is left in a page by the script, or by asking for it. */
const traces = (page: Page) =>
  page.evaluate(() => [
    ...[...document.querySelectorAll('script[src*="google"]')].map(({ outerHTML }) => outerHTML),
    ...['adsbygoogle', 'googlefc'].filter((name) => name in window),
  ]);

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.use({ locale: 'it-IT' });

// A browser may be set to ask not to be tracked, by a company too: the tests say themselves when it is.
test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'doNotTrack', { get: () => null });
  }),
);

test.describe('with no number of a unit, as published', () => {
  test('nothing is asked of Google, from the page of a book to its ending', async ({ page }) => {
    const asked = askedOfGoogle(page);
    await openBook(page, '');
    await expect(unit(page)).toHaveCount(0);
    await start(page);
    await toTheHour(page, 5);
    await expect(unit(page)).toHaveCount(0);
    await press(page, 'Apri la porta');
    await expect(page.getByRole('region', { name: 'Sostieni Bivio' })).toBeVisible();
    await expect(unit(page)).toHaveCount(0);
    await page.goto('./#/about');
    await expect(
      page.getByText('Nei libri per bambini e ragazzi non c’è pubblicità'),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Pubblicità' })).toHaveCount(0);
    await page.waitForLoadState('networkidle');

    expect(asked).toEqual([]);
    expect(await page.locator('script[src*="google"]').count()).toBe(0);
    expect(await page.evaluate(() => 'googlefc' in window || 'adsbygoogle' in window)).toBe(false);
  });
});

test.describe('where Google is asked for one', () => {
  test('never in the library, nor for a book under the age', async ({ page }) => {
    await madeUp(page);
    const asked = askedOfGoogle(page);
    await page.goto(`./${WITH}#/`);
    await expect(page.locator('.books > li').first()).toBeVisible();
    await openBook(page, WITH, ABOUT);
    await expect(unit(page)).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    expect(asked).toEqual([]);

    await openBook(page, WITH);
    await expect(shown(page)).toHaveCount(1);
    expect(asked.filter((url) => url.includes('adsbygoogle.js'))).toHaveLength(1);
  });

  test('the choices are opened again from the page about the app', async ({ page }) => {
    await madeUp(page);
    const asked = askedOfGoogle(page);
    await page.goto(`./${WITH}#/about`);
    await expect(page.getByRole('heading', { name: 'Pubblicità' })).toBeVisible();
    await expectAccessible(page, 'about, with adverts');
    expect(asked).toEqual([]);

    await press(page, 'Rivedi le scelte sulla pubblicità');
    await expect(page.locator('html')).toHaveAttribute('data-asked-again', 'yes');
  });
});

test.describe('away from a book with adverts', () => {
  /** The pages loaded since now, the one that is shown apart. */
  const loads = (page: Page) => {
    let count = 0;
    page.on('load', () => (count += 1));
    return () => count;
  };
  const cleanBook = async (page: Page) => {
    await expect(
      page.getByRole('button', { name: /^(Comincia|Continua) a leggere$/ }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('La notte breve');
    expect(await traces(page)).toEqual([]);
  };

  test('the script is in no other, whichever way one goes there', async ({ page }) => {
    await madeUp(page);
    const loaded = loads(page);
    await page.goto(`./${WITH}#/`);
    await expect(page.locator('.books > li').first()).toBeVisible();
    await page.evaluate((to) => (window.location.hash = to), SHORT);
    await expect(shown(page)).toHaveCount(1);
    expect(loaded()).toBe(1);

    // An address followed from the page of that book straight to another.
    await page.evaluate((to) => (window.location.hash = to), ABOUT);
    await expect.poll(loaded).toBe(2);
    await cleanBook(page);
    await press(page, ui.it.start);
    await expect(page).toHaveURL(/\/read$/);
    expect(await traces(page)).toEqual([]);

    // Back to that book, back again to the library, and from there on to the other.
    await page.evaluate((to) => (window.location.hash = to), SHORT);
    await expect(shown(page)).toHaveCount(1);
    await page.goBack();
    await expect.poll(loaded).toBe(3);
    await expect(page).toHaveURL(/glasshouse-night\/read$/);
    await expect(page.getByRole('article')).toBeVisible();
    expect(await traces(page)).toEqual([]);
    await page.goForward();
    await expect(shown(page)).toHaveCount(1);
    await page.getByRole('link', { name: 'Libreria' }).click();
    await expect(page.locator('.books > li').first()).toBeVisible();
    expect(await traces(page)).toEqual([]);
    const before = loaded();
    await page.evaluate((to) => (window.location.hash = to), ABOUT);
    await cleanBook(page);
    // Nothing to leave behind, nothing to load.
    expect(loaded()).toBe(before);
  });

  test('what was read is kept, and the page about the app is left the same way', async ({
    page,
  }) => {
    await madeUp(page);
    await openBook(page, WITH);
    await start(page);
    await press(page, 'Aspetta ancora');
    await expect(page.getByRole('article')).toContainText('È l’una');
    await page.evaluate(() => (window.location.hash = '#/about'));
    await expect(page.getByRole('heading', { name: 'Pubblicità' })).toBeVisible();
    expect(await traces(page)).toEqual([]);

    await press(page, 'Rivedi le scelte sulla pubblicità');
    await expect(page.locator('html')).toHaveAttribute('data-asked-again', 'yes');
    await page.evaluate((to) => (window.location.hash = to), ABOUT);
    await cleanBook(page);

    await page.evaluate((to) => (window.location.hash = `${to}/read`), SHORT);
    await expect(page.getByRole('article')).toContainText('È l’una');
  });
});

test.describe('the page loaded anew', () => {
  const COUNTER = 'https://counter.example/count';
  const counted = async (page: Page) => {
    const asked: string[] = [];
    await page.context().route(`${COUNTER}*`, (route) => {
      asked.push(new URL(route.request().url()).searchParams.get('p') as string);
      return route.fulfill({ contentType: 'image/gif', body: '' });
    });
    await page.addInitScript((endpoint) => {
      Object.assign(window, {
        bivioTestCounter: { endpoint, officialHosts: [window.location.hostname] },
      });
    }, COUNTER);
    return asked;
  };
  const nothingKept = (page: Page) =>
    page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get: () => {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      });
    });
  const goTo = (page: Page, hash: string) =>
    page.evaluate((to) => void (window.location.hash = to), hash);
  const title = (page: Page) => page.getByRole('heading', { level: 1 });
  /** In the page that comes: the one before may still be there when it is asked. */
  const clean = (page: Page) =>
    expect.poll(() => traces(page).catch(() => 'on its way')).toEqual([]);

  test('is the same visit, and the focus is on its title', async ({ page }) => {
    await madeUp(page);
    const asked = await counted(page);
    await page.goto(`./${WITH}#/`);
    await expect(page.locator('.books > li').first()).toBeVisible();
    const opened = () => asked.filter((name) => name === '/open/short-night').length;
    for (const [index, to] of ['#/', ABOUT, '#/about'].entries()) {
      await goTo(page, SHORT);
      await expect(shown(page)).toHaveCount(1);
      // Sent a moment after the book is there: what counts is brought apart.
      await expect.poll(opened).toBe(index + 1);
      await goTo(page, to);
      await clean(page);
      await expect(title(page)).toBeFocused();
      if (to === ABOUT) {
        await expect(page.getByRole('button', { name: ui.it.start })).toBeVisible();
        await expect.poll(() => asked).toContain('/open/glasshouse-night');
      }
    }
    expect(asked.filter((name) => name === '/open/glasshouse-night')).toHaveLength(1);
    expect(asked.filter((name) => name === '/')).toHaveLength(1);

    // Loaded by the reader, it is another.
    await page.reload();
    await expect.poll(() => asked.filter((name) => name === '/').length).toBe(2);
    await expect(title(page)).not.toBeFocused();
  });

  test('has what was chosen in it, where the browser keeps nothing', async ({ page }) => {
    await nothingKept(page);
    await madeUp(page);
    const asked = await counted(page);
    await page.goto(`./${WITH}#/about`);
    await expect.poll(() => asked).toEqual(['/']);
    await page.getByRole('checkbox', { name: 'Non contare le mie visite' }).check();
    await page.getByRole('combobox').click();
    await page.getByRole('option', { name: 'English' }).click();
    await goTo(page, SHORT);
    await expect(shown(page)).toHaveCount(1);
    await goTo(page, '#/about');
    await clean(page);
    await expect(page.getByRole('checkbox', { name: 'Do not count my visits' })).toBeChecked();
    await goTo(page, ABOUT);
    await expect(page.getByRole('button', { name: ui.en.start })).toBeVisible();
    expect(asked).toEqual(['/']);
  });

  test('does not ask again for a donation, where the browser keeps nothing', async ({ page }) => {
    await nothingKept(page);
    await madeUp(page);
    await page.goto(`./${WITH}${SHORT}`);
    await start(page);
    await press(page, 'Apri la porta');
    await press(page, 'Non mostrare più');
    await goTo(page, '#/');
    await clean(page);
    await expect(title(page)).toBeFocused();

    await goTo(page, SHORT);
    await start(page);
    await press(page, 'Apri la porta');
    await expect(shown(page)).toHaveCount(1);
    await expect(page.getByRole('region', { name: 'Sostieni Bivio' })).toHaveCount(0);
  });

  test('draws the focus on its title for who uses the keys, not for who points', async ({
    page,
  }) => {
    await madeUp(page);
    const drawn = () => title(page).evaluate((element) => getComputedStyle(element).outlineStyle);
    const library = page.getByRole('link', { name: 'Libreria' }).first();
    for (const [leave, outline] of [
      [() => library.click(), 'none'],
      [() => library.press('Enter'), 'solid'],
    ] as const) {
      await openBook(page, WITH, SHORT);
      await expect(shown(page)).toHaveCount(1);
      await leave();
      await clean(page);
      await expect(title(page)).toBeFocused();
      await expect.poll(drawn).toBe(outline);
    }
  });

  test.describe('with the app not kept on the device', () => {
    test.use({ serviceWorkers: 'block' });

    test('waits for the network, and never goes on with the script', async ({ context, page }) => {
      await madeUp(page);
      await openBook(page, WITH, ABOUT);
      await goTo(page, SHORT);
      await expect(shown(page)).toHaveCount(1);
      // The browser says in the console of each picture it cannot have.
      page.removeAllListeners('console');
      await context.setOffline(true);
      // Its code and its text are at hand: nothing but the script keeps it from being drawn.
      await goTo(page, ABOUT);
      await expect(title(page)).toHaveText('Serve la rete');
      await expect(page).toHaveTitle('Serve la rete');
      await expect(title(page)).toBeFocused();
      await expect(page.getByRole('button', { name: ui.it.start })).toHaveCount(0);
      await expectAccessible(page, 'no way yet');

      await page.getByRole('link', { name: 'Torna indietro' }).click();
      await expect(title(page)).toHaveText('La notte breve');
      await goTo(page, ABOUT);
      await expect(title(page)).toHaveText('Serve la rete');
      await context.setOffline(false);
      await expect(page.getByRole('button', { name: ui.it.start })).toBeVisible();
      await expect(title(page)).not.toHaveText('La notte breve');
      expect(await traces(page)).toEqual([]);
    });
  });
});

for (const [name, say] of [
  ['Do Not Track', { doNotTrack: '1' }],
  ['Global Privacy Control', { globalPrivacyControl: true }],
] as const) {
  test(`${name}: no advert, and nothing asked of Google`, async ({ page }) => {
    await page.addInitScript((says) => {
      for (const [key, value] of Object.entries(says)) {
        Object.defineProperty(navigator, key, { value });
      }
    }, say);
    const asked = askedOfGoogle(page);
    await openBook(page, WITH);
    await expect(unit(page)).toHaveCount(0);
    await start(page);
    await toTheHour(page, 5);
    await press(page, 'Apri la porta');
    await expect(page.getByRole('region', { name: 'Sostieni Bivio' })).toBeVisible();
    await expect(unit(page)).toHaveCount(0);
    await page.goto(`./${WITH}#/about`);
    await expect(page.getByText(/niente annunci e nessun contatto con Google/)).toBeVisible();
    await expect(page.getByRole('button', { name: /Rivedi le scelte/ })).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    expect(asked).toEqual([]);
    expect(await traces(page)).toEqual([]);
  });
}

test('a book for 17 and up has none, and nothing is asked for it', async ({ page }) => {
  await madeUp(page);
  const { asked } = await switchOf(page);
  const google = askedOfGoogle(page);
  await openBook(page, WITH, '#/book/night-ferry');
  await expect(page.getByRole('list', { name: 'In breve' })).toContainText('Da 17 anni');
  await page.waitForLoadState('networkidle');
  await expect(unit(page)).toHaveCount(0);
  expect(asked).toEqual([]);
  expect(google).toEqual([]);
  expect(await traces(page)).toEqual([]);

  await openBook(page, WITH);
  await expect(page.getByRole('list', { name: 'In breve' })).toContainText('Per adulti');
  await expect(shown(page)).toHaveCount(1);
});

test.describe('the switch of the author', () => {
  /** Another look at it, as a minute later. */
  const aMinute = (page: Page) => page.clock.fastForward(50_000);
  const title = (page: Page) => page.getByRole('heading', { level: 1 });

  test('is asked before Google is, with nothing of the reader, and only where there are adverts', async ({
    page,
  }) => {
    await madeUp(page);
    const { asked } = await switchOf(page);
    const google = askedOfGoogle(page);
    await page.goto(`./${WITH}#/`);
    await expect(page.locator('.books > li').first()).toBeVisible();
    for (const hash of [ABOUT, '#/about']) {
      await page.evaluate((to) => void (window.location.hash = to), hash);
      await expect(title(page)).toBeVisible();
      await page.waitForLoadState('networkidle');
    }
    expect(asked).toHaveLength(0);

    await openBook(page, WITH);
    await expect(shown(page)).toHaveCount(1);
    expect(asked).toHaveLength(1);
    const [only] = asked as [Request];
    expect(only.method()).toBe('GET');
    expect(only.postData()).toBeNull();
    expect(new URL(only.url()).search).toBe('');
    const headers = await only.allHeaders();
    expect(headers.cookie).toBeUndefined();
    expect(headers.referer).toBeUndefined();
    expect(google.length).toBeGreaterThan(0);
  });

  const bad: [string, Answer][] = [
    ['off', 'off'],
    ['an error', (route) => route.fulfill({ status: 500, json: { adverts: 'on' } })],
    ['missing', (route) => route.fulfill({ status: 404, body: 'no page' })],
    ['a page in its place', (route) => route.fulfill({ contentType: 'text/html', body: '<p>on' })],
    ['something else', (route) => route.fulfill({ json: { adverts: true } })],
    ['cut off', (route) => route.abort()],
    ['never there', () => Promise.resolve()],
  ];
  for (const [name, says] of bad) {
    test(`${name}: no advert, and nothing asked of Google`, async ({ page }) => {
      // The browser says in the console of each request that fails.
      page.removeAllListeners('console');
      await madeUp(page);
      const author = await switchOf(page, says);
      const google = askedOfGoogle(page);
      await openBook(page, WITH);
      const text = page.getByRole('button', { name: ui.it.start });
      const before = await text.boundingBox();
      await expect.poll(() => author.asked.length).toBe(1);
      await expect(unit(page)).toHaveCount(0, { timeout: 8_000 });
      expect(await text.boundingBox()).toEqual(before);
      await start(page);
      await press(page, 'Apri la porta');
      await expect(page.getByRole('region', { name: 'Sostieni Bivio' })).toBeVisible();
      await expect(unit(page)).toHaveCount(0, { timeout: 8_000 });
      expect(google).toEqual([]);
      expect(await traces(page)).toEqual([]);
    });
  }

  for (const [name, to] of [
    ['a book for children', ABOUT],
    ['the library', '#/'],
  ] as const) {
    test(`slow to answer, it brings nothing of Google to ${name}`, async ({ page }) => {
      await madeUp(page);
      let answer: () => void = () => undefined;
      const answered = new Promise<void>((resolve) => (answer = resolve));
      const author = await switchOf(page, async (route) => {
        await answered;
        await route.fulfill({ json: { adverts: 'on' } });
      });
      const google = askedOfGoogle(page);
      await page.goto(`./${WITH}#/about`);
      await press(page, 'Rivedi le scelte sulla pubblicità');
      await expect.poll(() => author.asked.length).toBe(1);
      await page.evaluate((hash) => void (window.location.hash = hash), to);
      await expect(
        to === ABOUT
          ? page.getByRole('button', { name: ui.it.start })
          : page.locator('.books > li').first(),
      ).toBeVisible();

      const response = page.waitForResponse('**/api/adverts');
      answer();
      await (await response).finished();
      // The script would be asked for at once: this is time enough, and more, to see it.
      await page.waitForTimeout(500);
      expect(google).toEqual([]);
      expect(await traces(page)).toEqual([]);
      await expect(page.locator('html')).not.toHaveAttribute('data-asked-again', 'yes');
    });
  }

  test('puts out an advert that is being seen, and the text does not move', async ({ page }) => {
    await page.clock.install();
    await madeUp(page);
    const author = await switchOf(page);
    await openBook(page, WITH);
    await expect(shown(page)).toHaveCount(1);
    await start(page);
    await toTheHour(page, 3);
    await expect(shown(page)).toHaveCount(1);
    const places = () =>
      page
        .locator('article p:not(.ad-label), .choices button')
        .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().y + window.scrollY));
    const before = await places();

    author.says = 'off';
    await aMinute(page);
    await expect(page.locator('ins.adsbygoogle')).toHaveCount(0);
    await expect(page.locator('iframe')).toHaveCount(0);
    expect(await places()).toEqual(before);

    // Its script cannot be taken out: the rule is the same, a page loaded anew on leaving.
    await page.evaluate(() => void (window.location.hash = '#/'));
    await expect(page.locator('.books > li').first()).toBeVisible();
    await expect.poll(() => traces(page).catch(() => 'on its way')).toEqual([]);
    const google = askedOfGoogle(page);
    await page.evaluate((to) => void (window.location.hash = to), SHORT);
    await expect(title(page)).toHaveText('La notte breve');
    await expect.poll(() => author.asked.length).toBe(3);
    await expect(unit(page)).toHaveCount(0);
    expect(google).toEqual([]);

    // On again, with nothing but the next book that is opened.
    author.says = 'on';
    await page.reload();
    await expect(shown(page)).toHaveCount(1);
  });

  test('puts out the one on the page of a book, and nothing moves', async ({ page }) => {
    await page.clock.install();
    await madeUp(page);
    const author = await switchOf(page);
    await openBook(page, WITH);
    await expect(shown(page)).toHaveCount(1);
    const button = page.getByRole('button', { name: ui.it.start });
    const before = await button.boundingBox();
    author.says = 'off';
    await aMinute(page);
    await expect(unit(page)).toHaveCount(0);
    expect(await button.boundingBox()).toEqual(before);
  });

  test('is never answered by what the app keeps on the device', async ({ page }) => {
    await madeUp(page);
    const author = await switchOf(page);
    await openBook(page, WITH);
    await keptForOffline(page);
    await page.reload();
    await expect(shown(page)).toHaveCount(1);
    expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
    author.says = 'off';
    await page.reload();
    await expect.poll(() => author.asked.length).toBe(3);
    await expect(unit(page)).toHaveCount(0);
    const keeps = await page.evaluate(async () => {
      const names = await caches.keys();
      const kept = await Promise.all(
        names.map(async (name) => (await (await caches.open(name)).keys()).map(({ url }) => url)),
      );
      return kept.flat().filter((url) => url.includes('api/'));
    });
    expect(keeps).toEqual([]);

    // With no network the installed app reads on, with no place for an advert and nothing asked.
    author.says = 'on';
    page.removeAllListeners('console');
    await page.context().setOffline(true);
    await page.reload();
    await expect(page.getByRole('button', { name: ui.it.start })).toBeVisible();
    await expect(unit(page)).toHaveCount(0);
    expect(author.asked).toHaveLength(3);
  });

  test('is the one of the server', async ({ page }) => {
    test.skip(!BEHIND_WORKER, 'There is no server to ask');
    const site = await startSite('/');
    try {
      await madeUp(page);
      for (const state of ['on', 'off', 'on'] as const) {
        await site.adverts(state);
        await page.goto(`${site.address}${WITH}${SHORT}`);
        await page.reload();
        await expect(page.getByRole('button', { name: ui.it.start })).toBeVisible();
        await page.waitForLoadState('networkidle');
        await expect(shown(page)).toHaveCount(state === 'on' ? 1 : 0);
        await expect(unit(page)).toHaveCount(state === 'on' ? 1 : 0);
      }
    } finally {
      await site.close();
    }
  });
});

test('an advert cannot be followed at once, nor as the notice over it goes', async ({ page }) => {
  await madeUp(page);
  const site = await startSite();
  const reach = () =>
    page.locator('.ad-unit-room').evaluate((room) => getComputedStyle(room).pointerEvents);
  await openBook(page, WITH, SHORT, site.address);
  await keptForOffline(page);
  await expect.poll(reach).toBe('auto');

  site.publish(process.env.BIVIO_NEXT_BUILD as string);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('button', { name: 'Ricarica' })).toBeVisible();
  expect(await reach()).toBe('none');
  const after = await page.evaluate(async () => {
    const later = [...document.querySelectorAll<HTMLElement>('.update button')].at(-1);
    later?.click();
    await new Promise((resolve) => setTimeout(resolve, 300));
    const room = document.querySelector('.ad-unit-room') as HTMLElement;
    return [
      document.querySelectorAll('.update button').length,
      getComputedStyle(room).pointerEvents,
    ];
  });
  expect(after).toEqual([0, 'none']);
  await expect.poll(reach).toBe('auto');
  await site.close();
});

for (const { width, height, size } of [
  { width: 320, height: 640, size: { width: 280, height: 100 } },
  { width: 390, height: 800, size: { width: 320, height: 100 } },
  { width: 960, height: 800, size: { width: 300, height: 250 } },
  { width: 1280, height: 800, size: { width: 300, height: 250 } },
]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height } });

    test('the places keep their room, before an advert and after', async ({ page }) => {
      let release = () => {};
      await madeUp(page, new Promise((resolve) => (release = resolve)));
      await openBook(page, WITH);
      await expect(unit(page)).toHaveCount(1);
      // The page says, above the place and a moment after the rest, that the book is on the device.
      await page.waitForTimeout(500);
      const before = await places(page);
      release();
      await expect(shown(page)).toHaveCount(1);
      expect(await places(page)).toEqual(before);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      const box = await page.locator('.ad-unit ins').boundingBox();
      expect(box).toMatchObject(size);
      const ins = page.locator('.ad-unit ins');
      await expect(ins).toHaveAttribute('data-ad-slot', AD_SLOT || '0');
      // What a unit that adapts may do on a phone, were it let: nothing moves for it.
      await ins.evaluate((element) => {
        element.style.cssText +=
          'width:100vw!important;max-width:none!important;height:auto!important';
        (element.firstElementChild as HTMLElement).style.cssText = 'width:100vw;height:400px';
      });
      expect(await places(page)).toEqual(before);
      expect(await overflow(page)).toBeLessThanOrEqual(0);

      // At the foot on a phone, beside the text on a wide screen.
      const text = await page.locator('.introduction').boundingBox();
      if (width < 960) {
        expect(box?.y).toBeGreaterThan((text?.y ?? 0) + (text?.height ?? 0));
      } else {
        expect(box?.x).toBeGreaterThan((text?.x ?? 0) + (text?.width ?? 0));
        expect(Math.abs((box?.y ?? 0) - (text?.y ?? 0))).toBeLessThan(100);
      }
      expect(await distance(page)).toBeGreaterThanOrEqual(150);
      await expectAccessible(page, 'the page of a book with an advert');

      await start(page);
      await toTheHour(page, 2);
      await expect(unit(page)).toHaveCount(0);
      await press(page, 'Aspetta l’ora dopo');
      // The fourth page of the visit.
      await expect(shown(page)).toHaveCount(1);
      await expect(page.getByRole('article').locator('.ad-unit')).toHaveCount(1);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      const inText = await unit(page).boundingBox();
      const way = await page.locator('button.way').first().boundingBox();
      expect((way?.y ?? 0) - (inText?.y ?? 0) - (inText?.height ?? 0)).toBeGreaterThan(150);
      expect(await distance(page)).toBeGreaterThanOrEqual(150);
      await expectAccessible(page, 'a long page with an advert');

      await press(page, 'Aspetta l’ora dopo');
      await press(page, 'Aspetta l’ora dopo');
      await expect(page.getByRole('article')).toContainText('Sono le cinque');
      await expect(unit(page)).toHaveCount(0);
      await press(page, 'Apri la porta');
      await expect(shown(page)).toHaveCount(1);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      expect(await distance(page)).toBeGreaterThanOrEqual(150);
      await expectAccessible(page, 'an ending with an advert');
    });

    for (const answer of ['Non ora', 'Non mostrare più']) {
      test(`«${answer}» does not bring the advert under the finger`, async ({ page }) => {
        await madeUp(page);
        await openBook(page, WITH);
        await start(page);
        await press(page, 'Apri la porta');
        await expect(shown(page)).toHaveCount(1);
        const button = page.getByRole('button', { name: answer, exact: true });
        await button.scrollIntoViewIfNeeded();
        const pressed = (await button.boundingBox()) as { x: number; y: number };
        const before = await unit(page).boundingBox();

        await button.click();
        await expect(page.getByRole('region', { name: 'Sostieni Bivio' })).toHaveCount(0);
        expect(await unit(page).boundingBox()).toEqual(before);
        const under = await page.evaluate(
          ({ x, y }) => document.elementFromPoint(x + 5, y + 5)?.closest('.ad-unit') ?? null,
          pressed,
        );
        expect(under).toBeNull();
      });
    }
  });
}

test.describe('when nothing comes', () => {
  test.use({ serviceWorkers: 'block', viewport: { width: 390, height: 800 } });

  test('a refused script leaves the screen as it is without adverts', async ({ page }) => {
    await openBook(page, '?ads=none');
    await page.waitForLoadState('networkidle');
    const without = await places(page);

    // The browser says of a refused request, in the console, that it failed.
    page.removeAllListeners('console');
    await page.context().route(SCRIPT, (route) => route.abort());
    await openBook(page, WITH);
    await expect(unit(page)).toHaveCount(0);
    await page.waitForLoadState('networkidle');
    expect(await places(page)).toEqual(without);

    await start(page);
    await toTheHour(page, 3);
    await expect(unit(page)).toHaveCount(0);
  });

  const HIDING = 'ins.adsbygoogle { display: none !important }';

  test('so does what hides the adverts and lets the script through', async ({ page }) => {
    await madeUp(page);
    const asked = askedOfGoogle(page);
    await page.addInitScript((content) => {
      const style = document.createElement('style');
      style.textContent = content;
      const root = new MutationObserver(() => {
        if (document.head) {
          document.head.append(style);
          root.disconnect();
        }
      });
      root.observe(document, { childList: true, subtree: true });
    }, HIDING);
    await openBook(page, WITH);
    await expect(unit(page)).toHaveCount(0);
    await start(page);
    await toTheHour(page, 3);
    await expect(unit(page)).toHaveCount(0);
    // No advert was asked for, to be shown to nobody.
    expect(asked.filter((url) => url.includes('doubleclick'))).toEqual([]);
  });

  test('and what hides them once they are there', async ({ page }) => {
    await madeUp(page);
    await openBook(page, WITH);
    await expect(shown(page)).toHaveCount(1);
    await page.addStyleTag({ content: HIDING });
    await expect(unit(page)).toHaveCount(0);
    await start(page);
    await toTheHour(page, 3);
    await expect(unit(page)).toHaveCount(0);
  });
});

test('with no network there is no place for one', async ({ context, page }) => {
  await madeUp(page);
  const site = await startSite();
  await openBook(page, WITH, SHORT, site.address);
  await keptForOffline(page);
  await openBook(page, WITH, SHORT, site.address);
  await expect(shown(page)).toHaveCount(1);
  await site.close();
  await context.setOffline(true);
  // The one on the screen leaves its room.
  await expect(unit(page)).toBeHidden();
  const asked = askedOfGoogle(page);

  await page.reload();
  await expect(page.getByRole('button', { name: ui.it.start })).toBeVisible();
  await expect(unit(page)).toHaveCount(0);
  await start(page);
  await toTheHour(page, 3);
  await expect(unit(page)).toHaveCount(0);
  expect(asked).toEqual([]);
});

test.describe('the build with the adverts of Google', () => {
  test.skip(process.env.BIVIO_E2E_WORKER !== '1', 'the policy is a header of the hosting');

  test('has a policy that lets them in, and the app works under it', async ({ page }) => {
    await madeUp(page);
    const site = await startSite('/bivio/', process.env.BIVIO_GOOGLE_BUILD as string);
    const policyOf = async (path: string) =>
      (await page.request.get(`${site.address}${path}`)).headers()['content-security-policy'];
    for (const path of ['', 'libro-glasshouse-night']) {
      expect(await policyOf(path), path).toContain("script-src 'self' 'unsafe-inline'");
      expect(await policyOf(path), path).toContain("object-src 'none'");
    }
    expect(await policyOf('sw.js')).toBeUndefined();

    // No word in the address: the build has them on. What the policy refuses, the console says, and
    // the test fails.
    await openBook(page, '', SHORT, site.address);
    await expect(shown(page)).toHaveCount(1);
    await expect(page.locator('html')).toHaveAttribute('data-inline', '2');
    await keptForOffline(page);
    // Given by the service worker too, with the page it keeps.
    const again = await page.reload();
    expect(again?.fromServiceWorker()).toBe(true);
    expect(again?.headers()['content-security-policy']).toContain("script-src 'self'");
    await expect(shown(page)).toHaveCount(1);
    await start(page);
    await toTheHour(page, 3);
    await expect(shown(page)).toHaveCount(1);
    await site.close();
  });

  test('brings a policy that was put right to whoever has the app already', async ({ page }) => {
    await madeUp(page);
    const site = await startSite('/bivio/', process.env.BIVIO_GOOGLE_BUILD as string);
    await openBook(page, '', SHORT, site.address);
    await keptForOffline(page);
    const policy = async () => {
      const answer = await page.reload();
      expect(answer?.fromServiceWorker()).toBe(true);
      await expect(page.getByRole('button', { name: ui.it.start })).toBeVisible();
      return answer?.headers()['content-security-policy'];
    };
    expect(await policy()).not.toContain('media-src');

    site.publish(process.env.BIVIO_CORRECTED_BUILD as string);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.getByRole('button', { name: 'Ricarica' }).click();
    await expect(page.getByRole('button', { name: 'Ricarica' })).toHaveCount(0);
    await expect.poll(policy).toContain('media-src https:');
    await site.close();
  });
});
