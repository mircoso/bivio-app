/**
 * The books that wait, behind the worker and in a browser: read by their administrator, published
 * from the moderation page, seen by the others and withdrawn. Each test has a server and a database
 * of its own: what is published here changes the library of nobody else.
 *
 * The site has the books of the tests alone, besides those that wait: one page of the library holds
 * them all, however many real ones there are, so that a book not found is a book not listed.
 */
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import {
  expectAccessible,
  expectDrawn,
  keptForOffline,
  savedGame,
  tabTo,
  test as base,
} from './fixtures';
import { openSession, settled } from './moderation-page';
import { startSite, type Site } from './site';

/** In `awaiting/`: one that passes the checks of a book, and one that does not. */
const DRAFT = { id: 'cellar-door', title: 'La porta della cantina' };
const ROUGH = { id: 'loose-thread', title: 'Il filo sciolto' };
/** Two of the app, in `books/`. */
const STORY = { id: 'short-night', title: 'La notte breve' };
const OTHER = { title: 'Il giro del borgo' };

const test = base.extend<{ site: Site; reader: Page }>({
  site: async ({ context }, use) => {
    const site = await startSite('/', process.env.BIVIO_FEW_BUILD);
    await use(site);
    // First who may still be asking it for something.
    await Promise.all(context.pages().map((page) => page.close()));
    await site.close();
  },
  /** Somebody else, on a device of their own. */
  reader: async ({ browser, site }, use) => {
    const context = await deviceOf(browser);
    const page = await context.newPage();
    await page.goto(site.address);
    // A page reloaded while the service worker takes charge is left without it until the next time.
    await keptForOffline(page);
    await use(page);
    await context.close();
  },
});
test.use({ locale: 'it-IT' });

const deviceOf = (browser: Browser) => browser.newContext({ locale: 'it-IT' });
/** The place of a book in the library. */
const entry = (page: Page, title: string) =>
  page
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const managed = (page: Page, title: string) =>
  page
    .getByRole('list', { name: 'Libri', exact: true })
    .getByRole('listitem')
    .filter({ has: page.locator('.who').getByText(title, { exact: true }) });

/** The moderation page, with a session already there. */
async function moderation(context: BrowserContext, site: Site): Promise<Page> {
  await openSession(context, new URL(site.address).hostname);
  const page = await context.newPage();
  await page.goto(`${site.address}moderazione`);
  await expect(page.getByRole('heading', { name: 'Libri', exact: true })).toBeVisible();
  await settled(page);
  return page;
}

async function change(page: Page, action: 'Pubblica' | 'Ritira', title: string): Promise<void> {
  const one = managed(page, title);
  await one.getByRole('button', { name: `${action}: ${title}` }).click();
  await one.getByRole('group').getByRole('button', { name: action, exact: true }).click();
  await expect(one.getByRole('status')).toHaveText(/^(Pubblicato|Ritirato)/);
}

/** The app as at any visit but the first: what it asks for goes through its service worker. */
async function underTheWorker(page: Page, site: Site): Promise<void> {
  await page.goto(site.address);
  await keptForOffline(page);
  await page.reload();
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
}

/** All that the device keeps for the site, but the games. */
const keptOf = (page: Page, id: string) =>
  page.evaluate(async (book) => {
    const names = await caches.keys();
    const urls = await Promise.all(
      names.map(async (name) => (await (await caches.open(name)).keys()).map(({ url }) => url)),
    );
    const files = urls.flat().filter((url) => url.includes(book));
    return [...files, ...Object.values(localStorage).filter((had) => String(had).includes(book))];
  }, id);

test('a book waits, is read by its administrator alone, and is published to everyone', async ({
  context,
  page,
  site,
  reader,
}) => {
  await expect(entry(reader, STORY.title)).toBeVisible();
  await expect(entry(reader, DRAFT.title)).toHaveCount(0);
  const author = await moderation(context, site);

  await underTheWorker(page, site);
  await expect(entry(page, DRAFT.title)).toContainText('In attesa');
  await expect(entry(page, ROUGH.title)).toContainText('In attesa');
  await entry(page, DRAFT.title).getByRole('link', { name: 'Leggi' }).click();
  await expect(page.getByText('lo vedi solo tu')).toBeVisible();
  await expect(page.getByText('Le opinioni si aprono quando')).toBeVisible();
  await page.getByRole('button', { name: 'Comincia a leggere' }).click();
  await page.getByRole('button', { name: 'Apri la porta' }).click();
  await expectDrawn(page.getByRole('img', { name: 'Una stanza vuota.' }));
  expect(await keptOf(page, DRAFT.id)).toEqual([]);

  // By its address nobody else is told that it is there.
  await reader.goto(`${site.address}#/book/${DRAFT.id}`);
  await expect(reader.getByText('Questo libro non c’è.')).toBeVisible();
  await expect(managed(author, ROUGH.title).getByRole('button')).toHaveCount(0);

  await change(author, 'Pubblica', DRAFT.title);

  await reader.goto(site.address);
  await expect(entry(reader, DRAFT.title)).toBeVisible();
  await expect(entry(reader, DRAFT.title)).not.toContainText('In attesa');
  await expect(entry(reader, ROUGH.title)).toHaveCount(0);
  // The library of the author had it as waiting: told by the other window, without a reload.
  await page.getByRole('link', { name: 'Libreria' }).click();
  await expect(entry(page, DRAFT.title)).toBeVisible();
  await expect(entry(page, DRAFT.title)).not.toContainText('In attesa');
});

test('a book published is kept and read with no network, and leaves the device once withdrawn', async ({
  context,
  site,
  reader,
}) => {
  const author = await moderation(context, site);
  await change(author, 'Pubblica', DRAFT.title);
  await reader.reload();
  await entry(reader, DRAFT.title).getByRole('link', { name: 'Leggi' }).click();
  await expect(reader.getByText('si legge anche senza rete')).toBeVisible();
  await reader.getByRole('button', { name: 'Comincia a leggere' }).click();
  await reader.getByRole('button', { name: 'Apri la porta' }).click();
  // Shown a little before it is written: a page left in between would lose the step.
  await expect.poll(() => savedGame(reader, DRAFT.id)).toContain('"room"');

  site.down(true);
  await reader.goto(site.address);
  await reader.reload();
  await expectDrawn(entry(reader, DRAFT.title).getByRole('img'));
  await entry(reader, DRAFT.title).getByRole('link', { name: 'Continua a leggere' }).click();
  await reader.getByRole('button', { name: 'Continua a leggere' }).click();
  await expectDrawn(reader.getByRole('img', { name: 'Una stanza vuota.' }));
  site.down(false);

  await author.getByRole('button', { name: 'Aggiorna' }).click();
  await settled(author);
  await change(author, 'Ritira', DRAFT.title);

  await reader.reload();
  // The game is still there, and it is said.
  await expect(reader.getByText('La tua partita è ancora su questo dispositivo')).toBeVisible();
  await reader.getByRole('link', { name: 'Libreria' }).click();
  await expect(entry(reader, STORY.title)).toBeVisible();
  await expect(entry(reader, DRAFT.title)).toHaveCount(0);
  await expect.poll(() => keptOf(reader, DRAFT.id)).toEqual([]);

  await author.getByRole('button', { name: 'Aggiorna' }).click();
  await settled(author);
  await change(author, 'Pubblica', DRAFT.title);
  await reader.reload();
  await entry(reader, DRAFT.title).getByRole('link', { name: 'Continua a leggere' }).click();
  await reader.getByRole('button', { name: 'Continua a leggere' }).click();
  await expect(reader.getByText('la stanza è vuota')).toBeVisible();
});

test('a book of the app is withdrawn for everyone, never to be seen again at the next start', async ({
  context,
  site,
  reader,
}) => {
  await expect(entry(reader, STORY.title)).toBeVisible();
  const author = await moderation(context, site);
  await managed(author, STORY.title).getByRole('button').first().click();
  await expect(managed(author, STORY.title).getByRole('group')).toContainText(
    'restano leggibili a chi ne conosce l’indirizzo',
  );
  await managed(author, STORY.title)
    .getByRole('group')
    .getByRole('button', { name: 'Ritira', exact: true })
    .click();
  await expect(managed(author, STORY.title).getByRole('status')).toContainText('Ritirato');

  await reader.reload();
  await expect(entry(reader, OTHER.title)).toBeVisible();
  await expect(entry(reader, STORY.title)).toHaveCount(0);

  // From now on it is known before anything is drawn: the server is not there to say it.
  site.down(true);
  await reader.reload();
  await expect(entry(reader, OTHER.title)).toBeVisible();
  expect(await entry(reader, STORY.title).count()).toBe(0);
  site.down(false);
  expect((await reader.request.get(`${site.address}api/books/${STORY.id}/reviews`)).status()).toBe(
    404,
  );
});

test('the books that wait leave every window as soon as the author signs out', async ({
  context,
  page,
  site,
}) => {
  const author = await moderation(context, site);
  await underTheWorker(page, site);
  await page.goto(`${site.address}#/book/${DRAFT.id}`);
  await page.getByRole('button', { name: 'Comincia a leggere' }).click();
  await expect(page.getByText('la porta è socchiusa')).toBeVisible();
  expect(await keptOf(page, DRAFT.id)).toEqual([]);

  await author.getByRole('button', { name: 'Esci' }).click();
  await expect(author.getByText('Sei uscito.')).toBeVisible();

  await expect(page.getByText('la porta è socchiusa')).toHaveCount(0);
  await expect(page.getByText('La tua partita è ancora su questo dispositivo')).toBeVisible();
  // Nor does going back bring anything of it: the browser had not kept the files either.
  await page.goto(site.address);
  await expect(entry(page, STORY.title)).toBeVisible();
  await expect(entry(page, DRAFT.title)).toHaveCount(0);
  expect(await keptOf(page, DRAFT.id)).toEqual([]);
});

test('without the server the library is as it was, at once', async ({ site, reader }) => {
  // It answers nothing, for as long as it is asked: nobody waits for it.
  site.stall('new-books/shelf.json');

  await reader.reload();

  await expect(entry(reader, STORY.title)).toBeVisible();
  await entry(reader, STORY.title).getByRole('link', { name: 'Leggi' }).click();
  await expect(reader.getByRole('button', { name: 'Comincia a leggere' })).toBeVisible();
  site.answer('new-books/shelf.json');
});

test.describe('on a small screen', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('all of it can be read, and done with the keyboard', async ({ context, page, site }) => {
    const author = await moderation(context, site);
    await author.setViewportSize({ width: 320, height: 640 });
    await expectAccessible(author, 'the books in the moderation page');

    await tabTo(author, author.getByRole('button', { name: `Pubblica: ${DRAFT.title}` }));
    await author.keyboard.press('Enter');
    const question = managed(author, DRAFT.title).getByRole('group');
    await expect(question.getByRole('button', { name: 'Annulla' })).toBeFocused();
    await expectAccessible(author, 'the question');
    await author.keyboard.press('Tab');
    await author.keyboard.press('Enter');
    await expect(managed(author, DRAFT.title).getByRole('status')).toBeFocused();

    await page.goto(site.address);
    await expect(entry(page, ROUGH.title)).toContainText('In attesa');
    await expectAccessible(page, 'the library of the administrator');
    await page.goto(`${site.address}#/book/${ROUGH.id}`);
    await expect(page.getByText('lo vedi solo tu')).toBeVisible();
    await expectAccessible(page, 'the page of a book that waits');
  });
});
