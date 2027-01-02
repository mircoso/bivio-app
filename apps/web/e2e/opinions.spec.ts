/**
 * The opinions in a browser, against the worker and its local database: what is sent is approved
 * with the script of moderation, as the author does, and taken down again afterwards, so that the
 * same tests can be run again on the same database (`--repeat-each`, with one worker).
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';
import { ABOUT, expectAccessible, keptForOffline, tabTo, test, ui } from './fixtures';

test.use({ locale: 'it-IT' });
// Each call of the moderation script starts wrangler, which takes some seconds.
test.slow();
// They share the books' opinions: one after the other.
test.describe.configure({ mode: 'default' });

const script = fileURLToPath(new URL('../scripts/moderate.ts', import.meta.url));
const moderate = (...args: string[]) =>
  execFileSync(
    process.execPath,
    [script, ...args, '--persist-to', process.env.BIVIO_E2E_STATE as string],
    { encoding: 'utf8' },
  );

/** A name of this run only: what an earlier one left behind is not taken for it. */
const named = (name: string) => `${name} ${test.info().repeatEachIndex}${test.info().retry}`;

const approved: string[] = [];
test.afterEach(() => {
  if (approved.length > 0) {
    moderate('remove', ...approved.splice(0));
  }
});

/** Approves what waits under a name. */
function approve(name: string): void {
  const blocks = moderate('pending').split('\n\n');
  const block = blocks.find((one) => one.includes(`  ${name}: `));
  const id = /#(\d+) /.exec(block ?? '')?.[1];
  expect(id, `nothing waits from ${name}`).toBeDefined();
  expect(moderate('approve', id as string)).toContain(`Approved: #${id}.`);
  approved.push(id as string);
}

async function write(page: Page, button: string, text: string, name: string): Promise<void> {
  await page.getByRole('button', { name: button, exact: true }).click();
  // Asked once a visit: a page loaded anew asks again.
  const question = page.getByRole('group', { name: 'Hai almeno 18 anni?' });
  const testo = page.getByRole('textbox', { name: 'Testo' });
  await expect(question.or(testo)).toBeVisible();
  if (await question.isVisible()) {
    await question.getByRole('button', { name: 'Sì', exact: true }).click();
  }
  await testo.fill(text);
  await page.getByRole('textbox', { name: 'Nome da mostrare' }).fill(name);
}

async function send(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Invia' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Ricevuto' })).toBeFocused();
}

test('a review is read before it appears, and then counts in the average', async ({ page }) => {
  await page.goto(`./${ABOUT}`);
  await page.getByRole('link', { name: 'Opinioni dei lettori' }).click();
  const zoe = named('Zoë');
  await write(page, 'Scrivi una recensione', '<b>Bello</b> davvero', zoe);
  await page.getByRole('radio', { name: '4 stelle' }).check();
  await send(page);

  await page.reload();
  await expect(page.getByText('Nessuna recensione ancora')).toBeVisible();

  approve(zoe);
  await page.reload();

  const reviews = page.getByRole('list', { name: 'Recensioni' });
  await expect(reviews.getByRole('listitem')).toContainText('<b>Bello</b> davvero');
  await expect(reviews.getByRole('listitem')).toContainText('4 su 5');
  await expect(page.getByText('4,0 su 5 · 1 recensione')).toBeVisible();
  await page.goto('./');
  await expect(page.getByText('4,0 su 5 · 1 recensione')).toBeVisible();
});

test('a spoiler stays closed until opened, and a reply goes under its post', async ({ page }) => {
  await page.goto('./#/book/town-walk/opinions');
  const [bo, ada] = [named('Bo'), named('Ada')];
  await write(page, 'Scrivi un messaggio', 'Il ponte crolla', bo);
  await page.getByRole('checkbox', { name: 'Rivela la trama' }).check();
  await send(page);
  approve(bo);
  await page.reload();

  const spoiler = page.getByText('Il ponte crolla');
  await expect(spoiler).toBeHidden();
  await page.getByText('Rivela la trama: mostra').click();
  await expect(spoiler).toBeVisible();

  await write(page, `Rispondi a ${bo}`, 'Davvero?', ada);
  await send(page);
  approve(ada);
  await page.reload();

  await expect(page.getByRole('list', { name: `Risposte a ${bo}` })).toContainText('Davvero?');
});

test('who says to be under age is answered kindly, and goes back to the book', async ({ page }) => {
  await page.goto('./#/book/town-walk/opinions');
  const write = page.getByRole('button', { name: 'Scrivi un messaggio', exact: true });
  await write.click();
  const question = page.getByRole('group', { name: 'Hai almeno 18 anni?' });
  await expect(question).toBeFocused();
  await expectAccessible(page, 'the question of the age');

  // With the keyboard alone.
  await tabTo(page, question.getByRole('button', { name: 'No', exact: true }));
  await page.keyboard.press('Enter');

  const answer = page.getByRole('group', { name: /Le opinioni le scrive un adulto/ });
  await expect(answer).toBeFocused();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expectAccessible(page, 'the answer to who is under age');
  await write.click();
  await expect(question).toBeVisible();
  await question.getByRole('button', { name: 'No', exact: true }).click();
  await answer.getByRole('link', { name: 'Torna al libro' }).click();
  await expect(page).toHaveURL(/#\/book\/town-walk$/);
});

test('the server takes nothing from who does not say to be of age', async ({ page }) => {
  await page.goto('./#/book/town-walk/opinions');

  for (const adult of [undefined, false]) {
    const sent = await page.request.post('./api/books/town-walk/opinions', {
      headers: { origin: new URL(page.url()).origin },
      data: { kind: 'post', text: 'Ciao', name: 'Ada', language: 'it', adult },
    });
    expect(sent.status()).toBe(403);
    expect(await sent.json()).toEqual({ error: 'adult' });
  }
});

test('a book for young children is only read, and the server takes nothing for it', async ({
  page,
}) => {
  await page.goto('./#/book/acorn-hunt/opinions');
  await expect(page.getByRole('heading', { name: 'Per i genitori' })).toBeVisible();
  await expect(page.getByText('Nessun messaggio.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Scrivi|Rispondi/ })).toHaveCount(0);
  await expectAccessible(page, 'opinions of a book for young children');

  const sent = await page.request.post('./api/books/acorn-hunt/opinions', {
    headers: { origin: new URL(page.url()).origin },
    data: { kind: 'post', text: 'Ciao', name: 'Ada', language: 'it', adult: true },
  });
  expect(sent.status()).toBe(403);
});

test('offline the opinions say they need the network, and the book is read', async ({
  context,
  page,
}) => {
  await page.goto(`./${ABOUT}`);
  await keptForOffline(page);
  await expect(page.getByRole('button', { name: ui.it.start })).toBeVisible();
  await context.setOffline(true);
  // Loaded from the device, with nothing of the lists at hand.
  await page.reload();
  await page.getByRole('link', { name: 'Opinioni dei lettori' }).click();

  await expect(page.getByText(/serve la rete/)).toBeVisible();
  await page.getByRole('link', { name: 'Torna al libro' }).click();
  await page.getByRole('button', { name: ui.it.start }).click();
  await expect(page.getByRole('article')).toBeVisible();

  await context.setOffline(false);
  await page.goto(`./${ABOUT}/opinions`);
  await expect(page.getByRole('button', { name: 'Scrivi una recensione' })).toBeVisible();
});

test('nothing of the service is kept on the device or answered by the worker of the page', async ({
  page,
}) => {
  await page.goto(`./${ABOUT}/opinions`);
  await keptForOffline(page);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Scrivi una recensione' })).toBeVisible();

  const kept = await page.evaluate(async () => {
    const found: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      found.push(...(await cache.keys()).map((request) => new URL(request.url).pathname));
    }
    return found;
  });
  expect(kept.length).toBeGreaterThan(0);
  expect(kept.filter((path) => path.startsWith('/api/'))).toEqual([]);

  // Gone to as a page, it is the server that answers, not the app kept on the device.
  const answered = await page.goto('./api/ratings');
  expect(answered?.headers()['cache-control']).toBe('no-store');
  expect(answered?.headers()['content-type']).toContain('application/json');
  await expect(page.locator('body')).toContainText('"ratings"');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} colours, at 320px`, () => {
    test.use({
      colorScheme,
      viewport: { width: 320, height: 700 },
      contextOptions: { reducedMotion: 'reduce' },
    });

    test('the opinions are accessible, and written with the keyboard alone', async ({ page }) => {
      const name = named(`Lungonomesenzaspazi ${colorScheme}`);
      await page.goto('./#/book/town-walk/opinions');
      const open = page.getByRole('button', { name: 'Scrivi una recensione' });
      await tabTo(page, open);
      await page.keyboard.press('Enter');
      const question = page.getByRole('group', { name: 'Hai almeno 18 anni?' });
      await expect(question).toBeFocused();
      await tabTo(page, question.getByRole('button', { name: 'Sì', exact: true }));
      await page.keyboard.press('Enter');
      await expect(page.getByRole('radio', { name: '1 stella' })).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await expect(page.getByRole('radio', { name: '3 stelle' })).toBeChecked();
      await page.keyboard.press('Tab');
      await page.keyboard.type('Parolalunghissimasenzaspazi'.repeat(4));
      await page.keyboard.press('Tab');
      await page.keyboard.type(name);
      await expectAccessible(page, 'opinions with the form open');
      await tabTo(page, page.getByRole('button', { name: 'Invia' }));
      await page.keyboard.press('Enter');
      await expect(page.getByRole('status').filter({ hasText: 'Ricevuto' })).toBeFocused();

      approve(name);
      await page.reload();
      await expect(page.getByRole('list', { name: 'Recensioni' })).toContainText(name);
      await expectAccessible(page, 'opinions with a review');
      // Written from right to left, nothing goes out of the page either.
      await page.evaluate(() => (document.documentElement.dir = 'rtl'));
      await expectAccessible(page, 'opinions from right to left');
    });
  });
}
