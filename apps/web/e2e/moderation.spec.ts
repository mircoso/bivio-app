/**
 * The moderation page in a browser, against the worker and its local database: what is sent from
 * the site is read, published, refused and taken down as the author does it.
 */
import { expect, type Page } from '@playwright/test';
import { expectAccessible, keptForOffline, tabTo, test } from './fixtures';
import { settled } from './moderation-page';

test.use({ locale: 'it-IT' });
// They share the queue: one after the other.
test.describe.configure({ mode: 'default' });

const KEY = process.env.BIVIO_E2E_KEY as string;
/** A book no test of the opinions uses: what is published here is not in their way. */
const BOOK = 'glasshouse-night';
const OPINIONS = `./#/book/${BOOK}/opinions`;

/** A name of this run only: what an earlier one left behind is not taken for it. */
const named = (name: string) =>
  `${name} ${test.info().parallelIndex}${test.info().repeatEachIndex}${test.info().retry}`;

/** Sends a message to the discussion, as the site does. */
async function sent(page: Page, name: string, text: string): Promise<void> {
  const response = await page.request.post(`./api/books/${BOOK}/opinions`, {
    headers: { origin: new URL(page.url()).origin },
    data: { kind: 'post', text, name, language: 'it' },
  });
  expect(response.status()).toBe(202);
}

const field = (page: Page) => page.getByLabel('Chiave');
const enter = (page: Page) => page.getByRole('button', { name: 'Entra' });
const waiting = (page: Page) => page.getByRole('list', { name: 'In attesa' });
const published = (page: Page) => page.getByRole('list', { name: 'Pubblicate di recente' });
/** The place of what someone wrote, wherever it is listed. */
const entry = (page: Page, name: string) =>
  page.getByRole('listitem').filter({ has: page.locator('.who').getByText(name, { exact: true }) });
const outcome = (page: Page, name: string) => entry(page, name).getByRole('status');
const question = (page: Page) => page.getByRole('group');
const refresh = (page: Page) => page.getByRole('button', { name: 'Aggiorna' });
const button = (page: Page, action: string, name: string) =>
  page.getByRole('button', { name: `${action}: ${name}`, exact: true });

async function signIn(page: Page): Promise<void> {
  await page.goto('./moderazione');
  await field(page).fill(KEY);
  await enter(page).click();
  await expect(page.getByRole('heading', { name: 'In attesa' })).toBeVisible();
  await settled(page);
}

/** Takes down what a test has published. */
async function takeDown(page: Page, name: string): Promise<void> {
  await button(page, 'Togli dal sito', name).click();
  await question(page).getByRole('button', { name: 'Togli dal sito' }).click();
  await expect(outcome(page, name)).toHaveText('Tolta dal sito e cancellata.');
}

test('an opinion sent from the site is read, published, and then taken down', async ({
  context,
  page,
}) => {
  const zoe = named('Zoë');
  const text = '<img src=x onerror=alert(1)> <b>Bello</b> davvero';
  await page.goto(OPINIONS);
  await page.getByRole('button', { name: 'Scrivi un messaggio' }).click();
  await page.getByRole('textbox', { name: 'Testo' }).fill(text);
  await page.getByRole('textbox', { name: 'Nome da mostrare' }).fill(zoe);
  await page.getByRole('button', { name: 'Invia' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Ricevuto' })).toBeFocused();

  const author = await context.newPage();
  await signIn(author);
  await expect(waiting(author)).toContainText(text);
  await expect(author.locator('img')).toHaveCount(0);
  await expect(waiting(author)).toContainText('La notte della serra');
  await button(author, 'Approva', zoe).click();
  await expect(outcome(author, zoe)).toHaveText('Pubblicata.');
  await expect(outcome(author, zoe)).toBeFocused();
  await refresh(author).click();
  await expect(published(author)).toContainText(zoe);

  await page.reload();
  await expect(page.getByRole('list', { name: 'Discussione' })).toContainText(zoe);

  await takeDown(author, zoe);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Scrivi un messaggio' })).toBeVisible();
  await expect(page.getByText(zoe)).toHaveCount(0);
});

test('an opinion that is refused is gone, there and on the site', async ({ page }) => {
  const bo = named('Bo');
  await page.goto('./');
  await sent(page, bo, 'Compra qui');
  await signIn(page);

  await button(page, 'Rifiuta', bo).click();
  await question(page).getByRole('button', { name: 'Annulla' }).click();
  await expect(waiting(page)).toContainText(bo);
  await button(page, 'Rifiuta', bo).click();
  await question(page).getByRole('button', { name: 'Rifiuta' }).click();

  await expect(outcome(page, bo)).toHaveText('Rifiutata e cancellata.');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Pubblicate di recente' })).toBeVisible();
  await expect(page.getByText(bo)).toHaveCount(0);
});

test('after signing out nothing can be done any more', async ({ context, page }) => {
  const eva = named('Eva');
  await page.goto('./');
  await sent(page, eva, 'Ciao');
  await signIn(page);
  // Left open in another window, with its buttons.
  const other = await context.newPage();
  await other.goto('./moderation');
  await expect(waiting(other)).toContainText(eva);
  await settled(other);

  await page.getByRole('button', { name: 'Esci' }).click();
  await expect(page.getByText('Sei uscito.')).toBeFocused();
  await expect(field(page)).toBeVisible();
  await page.reload();
  await expect(field(page)).toBeVisible();

  await button(other, 'Approva', eva).click();
  await expect(other.getByText('La sessione è finita')).toBeFocused();
  await expect(other.getByText(eva)).toHaveCount(0);

  await signIn(other);
  await expect(waiting(other)).toContainText(eva);
  await button(other, 'Rifiuta', eva).click();
  await question(other).getByRole('button', { name: 'Rifiuta' }).click();
  await expect(outcome(other, eva)).toHaveText('Rifiutata e cancellata.');
});

test('a second press in the same point never reaches the next entry', async ({ page }) => {
  const names = ['Uno', 'Due', 'Tre', 'Quattro', 'Cinque'].map(named) as [
    string,
    string,
    string,
    string,
    string,
  ];
  await page.goto('./');
  for (const name of names) {
    await sent(page, name, 'Sì');
  }
  await signIn(page);
  const [approved, refused, ...others] = names;
  const changed: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'POST') {
      changed.push(new URL(request.url()).pathname);
    }
  });
  const place = async (name: string) => (await entry(page, name).boundingBox())?.y;
  /** Presses with the mouse, and presses again where it is, time after time. */
  const press = async (action: string, name: string, second: () => Promise<void>) => {
    const target = action === '' ? question(page) : page;
    const found = target.getByRole('button', {
      name: action === '' ? 'Rifiuta' : `${action}: ${name}`,
      exact: true,
    });
    await found.scrollIntoViewIfNeeded();
    const box = await found.boundingBox();
    if (box === null) {
      throw new Error(`Nothing to press for ${name}`);
    }
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await second();
    for (let again = 0; again < 3; again += 1) {
      // Each is a press of its own, not the second of a pair.
      await page.mouse.down({ clickCount: 1 });
      await page.mouse.up({ clickCount: 1 });
    }
  };

  await button(page, 'Approva', approved).scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => window.scrollY);
  const next = await place(refused);
  await press('Approva', approved, () => expect(outcome(page, approved)).toHaveText('Pubblicata.'));
  expect(changed).toHaveLength(1);
  expect(await place(refused)).toBe(next);
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);

  await button(page, 'Rifiuta', refused).click();
  await press('', refused, () =>
    expect(outcome(page, refused)).toHaveText('Rifiutata e cancellata.'),
  );
  expect(changed).toHaveLength(2);
  await expect(question(page)).toHaveCount(0);
  await page.reload();
  for (const name of others) {
    await expect(waiting(page)).toContainText(name);
  }
  await settled(page);

  await takeDown(page, approved);
  for (const name of others) {
    // The question asked in the entry before has moved this one.
    await settled(page);
    await button(page, 'Rifiuta', name).click();
    await question(page).getByRole('button', { name: 'Rifiuta' }).click();
    await expect(outcome(page, name)).toHaveText('Rifiutata e cancellata.');
  }
});

test('a wrong key opens nothing, and the right one leaves nothing a script could read', async ({
  page,
}) => {
  await page.goto('./moderazione');
  await field(page).fill('not-the-key-of-the-tests');
  await enter(page).click();
  await expect(page.getByRole('alert')).toHaveText('La chiave non è quella giusta.');
  await field(page).fill(KEY);
  await enter(page).click();
  await expect(page.getByRole('heading', { name: 'In attesa' })).toBeVisible();

  const kept = await page.evaluate(() => ({
    cookie: document.cookie,
    local: JSON.stringify({ ...localStorage }),
    session: JSON.stringify({ ...sessionStorage }),
    address: location.href,
  }));
  expect(kept.cookie).toBe('');
  expect(kept.local + kept.session + kept.address).not.toContain(KEY);
  // Sent to the routes of moderation alone.
  const cookies = await page.context().cookies();
  expect(cookies).toMatchObject([
    { path: '/api/moderation', httpOnly: true, secure: true, sameSite: 'Strict' },
  ]);
});

test('it is the page of the server, never one kept on the device, and counts no visit', async ({
  context,
  page,
}) => {
  await page.goto('./');
  await keptForOffline(page);
  const asked: string[] = [];
  const origin = new URL(page.url()).origin;
  context.on('request', (request) => {
    if (!request.url().startsWith(`${origin}/`) && !request.url().startsWith('data:')) {
      asked.push(request.url());
    }
  });

  for (const address of ['./moderazione', './moderation']) {
    const answered = await page.goto(address);

    expect(answered?.fromServiceWorker(), address).toBe(false);
    expect(answered?.headers()).toMatchObject({
      'x-robots-tag': 'noindex, nofollow',
      'cache-control': 'no-store',
    });
    await expect(page).toHaveTitle('Moderazione');
    await expect(field(page)).toBeVisible();
    await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
  }

  const kept = await page.evaluate(async () => {
    const found: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      found.push(...(await cache.keys()).map((request) => new URL(request.url).pathname));
    }
    return found;
  });
  expect(kept.length).toBeGreaterThan(0);
  expect(kept.filter((path) => /modera/.test(path))).toEqual([]);
  expect(asked).toEqual([]);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} colours, at 320px`, () => {
    test.use({
      colorScheme,
      viewport: { width: 320, height: 700 },
      contextOptions: { reducedMotion: 'reduce' },
    });

    test('it is accessible, and used with the keyboard alone', async ({ page }) => {
      const name = named(`Lungonomesenzaspazi ${colorScheme}`);
      await page.goto('./');
      await sent(page, name, 'Parolalunghissimasenzaspazi'.repeat(4));
      await page.goto('./moderazione');
      await expect(field(page)).toBeVisible();
      await expectAccessible(page, 'the key of moderation');
      await tabTo(page, field(page));
      await page.keyboard.type(KEY);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: 'Moderazione' })).toBeFocused();
      await expectAccessible(page, 'what waits');

      await tabTo(page, button(page, 'Segna come spoiler', name));
      await page.keyboard.press('Enter');
      await expect(button(page, 'Non è uno spoiler', name)).toBeFocused();
      await tabTo(page, button(page, 'Rifiuta', name));
      await page.keyboard.press('Enter');
      await expect(question(page).getByRole('button', { name: 'Annulla' })).toBeFocused();
      await expectAccessible(page, 'the question before refusing');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(outcome(page, name)).toBeFocused();
      await expectAccessible(page, 'what became of an entry');
      await tabTo(page, refresh(page));
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: 'In attesa' })).toBeVisible();
      await expect(page.getByText(name)).toHaveCount(0);
    });
  });
}
