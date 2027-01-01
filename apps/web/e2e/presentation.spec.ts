/**
 * What the presentation of a book for children reaches and what it leaves alone, measured in the
 * browser: the capitals, the size of what is pressed, large text and the history of the filters.
 */
import { expect, type Locator, type Page } from '@playwright/test';
import { expectAccessible, test, readTheQuestion } from './fixtures';

const way = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** The texts shown in capitals by the style, among those within. */
const capitalised = (within: Locator) =>
  within.evaluate((root) =>
    [root, ...root.querySelectorAll('*')].flatMap((element) => {
      const own = [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join('')
        .trim();
      const shown = own !== '' && element.checkVisibility();
      return shown && getComputedStyle(element).textTransform === 'uppercase' ? [own] : [];
    }),
  );

/** The texts shown within as they are written, which is how grown-ups read them. */
const plain = (within: Locator) =>
  within.evaluate((root) =>
    [root, ...root.querySelectorAll('*')].flatMap((element) => {
      const own = [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join('')
        .trim();
      // A list of choices is drawn by the browser itself.
      const shown = own !== '' && element.tagName !== 'OPTION' && element.checkVisibility();
      return shown && getComputedStyle(element).textTransform !== 'uppercase' ? [own] : [];
    }),
  );

/** Nothing that can be pressed or written in is lower than a small finger needs. */
async function expectBigTargets(page: Page, where: string): Promise<void> {
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('button, a[href], input, select, summary, [role=option]')]
      .filter((element) => element.checkVisibility())
      // What an open dialog covers cannot be pressed.
      .filter((element) => {
        const dialog = document.querySelector('dialog[open]');
        return !dialog || dialog.contains(element);
      })
      .flatMap((element) => {
        const { height } = element.getBoundingClientRect();
        const name = element.textContent?.trim() || element.tagName;
        return height < 48 ? [`${name}: ${height}`] : [];
      }),
  );
  expect(small, `targets under 48px: ${where}`).toEqual([]);
}

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const cancel = (page: Page) => way(page, 'Continua a leggere');

/** In a picture book what undoes a reading is two steps away. */
async function forGrownUps(page: Page, action: string): Promise<void> {
  await way(page, 'Per i grandi').click();
  await way(page, 'Sono un grande').click();
  await way(page, action).click();
}

test.describe('a book in capitals', () => {
  test.use({ locale: 'it-IT' });

  test('has in capitals everything a child reads, and as written what is for grown-ups', async ({
    page,
  }) => {
    const body = page.locator('body');
    const dialog = page.getByRole('dialog');
    await page.goto('./#/book/acorn-hunt');
    await expect(way(page, 'Comincia a leggere')).toBeVisible();
    // Behind the worker there are opinions, under a heading for parents.
    const forParents = process.env.BIVIO_E2E_WORKER
      ? ['Per i genitori', 'Opinioni dei lettori']
      : [];
    await expect.poll(() => plain(body)).toEqual(forParents);

    await way(page, 'Comincia a leggere').click();
    await expect(page.getByRole('article')).toBeVisible();
    // The page, the ways and the tools; not the way out for grown-ups.
    expect(await plain(body)).toEqual(['Per i grandi']);

    await way(page, 'Scheda del personaggio').click();
    await expect(page.getByRole('complementary')).toBeVisible();
    expect(await plain(dialog)).toEqual([]);
    await way(page, 'Chiudi').click();

    // Behind the second press everything is for grown-ups: the question, the saves.
    await way(page, 'Per i grandi').click();
    expect(await capitalised(dialog)).toEqual([]);
    await way(page, 'Sono un grande').click();
    expect(await capitalised(dialog)).toEqual([]);
    await way(page, 'Ricomincia').click();
    await expect(dialog).toBeVisible();
    expect(await capitalised(dialog)).toEqual([]);
    await readTheQuestion(page);
    await cancel(page).click();

    await forGrownUps(page, 'Salvataggi');
    await expect(dialog).toBeVisible();
    expect(await capitalised(dialog)).toEqual([]);

    // The page of the book, with a game in progress.
    await page.goto('./#/book/acorn-hunt');
    await expect(way(page, 'Continua a leggere')).toBeVisible();
    await expect
      .poll(async () => (await plain(body)).sort())
      .toEqual([...forParents, 'Per i grandi'].sort());
    // There too what undoes the reading is for grown-ups, and in their letters.
    await expect(way(page, 'Ricomincia')).toBeHidden();
    await way(page, 'Per i grandi').click();
    await way(page, 'Sono un grande').click();
    expect(await capitalised(dialog)).toEqual([]);
    await way(page, 'Ricomincia').click();
    expect(await capitalised(dialog.last())).toEqual([]);
  });

  test('has the whole map panel in capitals, and leaves the invitation as it is', async ({
    page,
  }) => {
    // The town has a map and asks for donations: it is put in capitals by hand.
    await page.goto('./#/book/town-walk');
    await way(page, 'Comincia a leggere').click();
    await expect(page.getByRole('article')).toBeVisible();
    await page.locator('.reader').evaluate((screen) => (screen.dataset.letters = 'capitals'));

    await way(page, 'Mappa').click();
    const map = page.getByRole('dialog');
    await expect(map).toBeVisible();
    const inCapitals = await capitalised(map);
    expect(inCapitals).toContain('La piazza');
    expect(await plain(map)).toEqual([]);
    await way(page, 'Chiudi').click();

    await way(page, 'Torna a casa').click();
    const invite = page.getByRole('region', { name: 'Sostieni Bivio' });
    await expect(invite).toBeVisible();
    expect(await capitalised(invite)).toEqual([]);
  });
});

test.describe('a picture book', () => {
  test.use({ locale: 'it-IT', viewport: { width: 320, height: 700 } });

  test('offers nothing to press smaller than a small finger needs', async ({ page }) => {
    await page.goto('./#/book/acorn-hunt');
    await expect(way(page, 'Comincia a leggere')).toBeVisible();
    await expectBigTargets(page, 'page of the book');
    await page.getByRole('combobox').click();
    await expectBigTargets(page, 'list of languages');
    await page.keyboard.press('Escape');

    await way(page, 'Comincia a leggere').click();
    await expectBigTargets(page, 'page');
    await way(page, 'Scheda del personaggio').click();
    await expectBigTargets(page, 'sheet');
    await way(page, 'Chiudi').click();
    await way(page, 'Per i grandi').click();
    await expectBigTargets(page, 'gate for grown-ups');
    await way(page, 'Sono un grande').click();
    await expectBigTargets(page, 'actions for grown-ups');
    await way(page, 'Ricomincia').click();
    await expectBigTargets(page, 'confirmation');
    await readTheQuestion(page);
    await cancel(page).click();
    await forGrownUps(page, 'Salvataggi');
    await expectBigTargets(page, 'saves');
    await page.keyboard.press('Escape');

    await way(page, 'Vai allo stagno').click();
    await way(page, 'Firma sul sasso').click();
    await expect(page.getByRole('textbox')).toBeVisible();
    await expectBigTargets(page, 'answer');
    await page.getByRole('textbox').fill('Ada');
    await way(page, 'Conferma').click();
    await expect(page.getByRole('link', { name: 'Torna alla libreria' })).toBeVisible();
    await expectBigTargets(page, 'ending');

    // What forgets is behind the gate, here too, and is written as for grown-ups.
    await expect(way(page, 'Ricomincia da zero')).toHaveCount(0);
    await way(page, 'Per i grandi').click();
    await way(page, 'Sono un grande').click();
    // The last page has a button of the same name, outside the panel.
    await page.getByRole('dialog').getByRole('button', { name: 'Ricomincia', exact: true }).click();
    const question = page.getByRole('dialog');
    await expect(way(page, 'Ricomincia da zero')).toBeVisible();
    expect(await capitalised(question)).toEqual([]);
    await expectBigTargets(page, 'question after an ending');
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await readTheQuestion(page);
    await way(page, 'Annulla').click();

    // The child is asked nothing: the story starts again at once.
    await way(page, 'Ricomincia').click();
    await expect(way(page, 'Vai allo stagno')).toBeVisible();
    await expect(question).toBeHidden();
  });

  test('opens what is for grown-ups from the keyboard, the way out first', async ({ page }) => {
    await page.goto('./#/book/acorn-hunt');
    await way(page, 'Comincia a leggere').click();
    const open = way(page, 'Per i grandi');
    await open.focus();

    await page.keyboard.press('Enter');
    await expect(way(page, 'Torna al libro')).toBeFocused();
    // A second press of the same key goes back to the book: nothing is undone by drumming.
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(open).toBeFocused();

    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(way(page, 'Sono un grande')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(way(page, 'Salvataggi')).toBeFocused();
    await expectAccessible(page, 'what is for grown-ups');
  });

  test('opens the sheet in view, in the middle of a reading too', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('./#/book/acorn-hunt');
    await way(page, 'Comincia a leggere').click();
    await way(page, 'Vai allo stagno').click();

    await way(page, 'Scheda del personaggio').click();

    await expect(page.getByRole('heading', { name: 'Hai con te' })).toBeInViewport({ ratio: 1 });
    await expect(way(page, 'Chiudi')).toBeInViewport({ ratio: 1 });
  });

  test('keeps the small sound easy to read', async ({ page }) => {
    await page.goto('./#/book/acorn-hunt');
    await way(page, 'Comincia a leggere').click();

    const share = await page.getByRole('article').evaluate((article) => {
      const sound = article.appendChild(document.createElement('span'));
      sound.className = 'sound';
      sound.dataset.size = 'small';
      const size = (element: Element) => parseFloat(getComputedStyle(element).fontSize);
      return size(sound) / size(article);
    });
    expect(share).toBeGreaterThanOrEqual(0.85);
    expect(share).toBeLessThanOrEqual(0.9);
  });

  test('breaks no word with a hyphen', async ({ page }) => {
    await page.goto('./#/book/acorn-hunt');
    await way(page, 'Comincia a leggere').click();

    for (const text of [page.getByRole('article'), way(page, 'Vai allo stagno')]) {
      expect(await text.evaluate((element) => getComputedStyle(element).hyphens)).toBe('manual');
    }
  });

  test('shows its words at once after a choice', async ({ page }) => {
    await page.goto('./#/book/acorn-hunt');
    await way(page, 'Comincia a leggere').click();
    await way(page, 'Vai allo stagno').click();

    const moving = await page.evaluate(() =>
      [...document.querySelectorAll('.story, .story *')].flatMap((element) => {
        const { animationName, transitionDuration } = getComputedStyle(element);
        const still = animationName === 'none' && /^(0s(, )?)+$/.test(transitionDuration);
        return still ? [] : [`${element.tagName}.${element.className}`];
      }),
    );
    expect(moving).toEqual([]);
  });
});

test.describe('at 320px with text twice as large', () => {
  test.use({ locale: 'it-IT', viewport: { width: 320, height: 700 } });
  const large = (page: Page) => page.addStyleTag({ content: 'html { font-size: 200% }' });

  test('the library and the pages of a book do not scroll sideways', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('listitem').first()).toBeVisible();
    await large(page);
    expect(await sideways(page), 'library').toBeLessThanOrEqual(0);

    for (const id of ['acorn-hunt', 'glasshouse-night']) {
      await page.goto(`./#/book/${id}`);
      await expect(way(page, 'Comincia a leggere')).toBeVisible();
      await large(page);
      expect(await sideways(page), `page of ${id}`).toBeLessThanOrEqual(0);
      await way(page, 'Comincia a leggere').click();
      await large(page);
      expect(await sideways(page), `reading ${id}`).toBeLessThanOrEqual(0);
    }
  });
});

test.describe('a filter of the library', () => {
  test.use({ locale: 'it-IT' });

  test('moved through with the arrows adds one step to go back over', async ({ page }) => {
    await page.goto('./');
    const genre = page.getByRole('combobox', { name: 'Genere' });
    await genre.focus();
    const steps = () => page.evaluate(() => window.history.length);
    const before = await steps();

    for (let press = 0; press < 3; press += 1) {
      await page.keyboard.press('ArrowDown');
    }

    expect(await genre.inputValue()).not.toBe('');
    expect(await steps()).toBe(before + 1);
    await page.goBack();
    await expect(genre).toHaveValue('');
  });
});
