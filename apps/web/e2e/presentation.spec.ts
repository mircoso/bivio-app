/**
 * What the presentation of a book for children reaches and what it leaves alone, measured in the
 * browser: the capitals, the size of what is pressed, large text and the history of the filters.
 */
import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './fixtures';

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

test.describe('a book in capitals', () => {
  test.use({ locale: 'it-IT' });

  test('has in capitals its own words and what is pressed to read on, nothing else', async ({
    page,
  }) => {
    const title = 'Tilla e la ghianda';
    const description = 'Una scoiattola cerca la merenda.';
    const body = page.locator('body');
    await page.goto('./#/book/acorn-hunt');
    await expect(way(page, 'Comincia a leggere')).toBeVisible();
    expect(await capitalised(body)).toEqual([title, description, 'Comincia a leggere']);

    await way(page, 'Comincia a leggere').click();
    await expect(page.getByRole('article')).toBeVisible();
    const meadow = 'Tilla è nel prato. Ha fame.';
    const ways = ['Guarda sotto la foglia', 'Vai allo stagno'];
    expect(await capitalised(body)).toEqual([title, meadow, ...ways]);

    await way(page, 'Scheda del personaggio').click();
    expect(await capitalised(page.getByRole('complementary'))).toEqual([
      'Hai con te',
      'Ancora nulla.',
    ]);
    await way(page, 'Chiudi la scheda').click();

    await way(page, 'Ricomincia').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await capitalised(page.getByRole('dialog'))).toEqual([]);
    await cancel(page).click();

    await way(page, 'Salvataggi').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await capitalised(page.getByRole('dialog'))).toEqual([]);

    // The page of the book, with a game in progress.
    await page.goto('./#/book/acorn-hunt');
    await expect(way(page, 'Continua a leggere')).toBeVisible();
    expect(await capitalised(body)).toEqual([title, description, 'Continua a leggere']);
    await way(page, 'Ricomincia').click();
    expect(await capitalised(page.getByRole('dialog'))).toEqual([]);
  });

  test('leaves the map panel and the invitation as they are', async ({ page }) => {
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
    for (const chrome of ['Mappa', 'Chiudi', 'Elenco', 'Ingrandisci']) {
      expect(inCapitals).not.toContain(chrome);
    }
    await way(page, 'Chiudi').click();

    await way(page, 'Torna a casa').click();
    const invite = page.getByRole('region', { name: 'Sostieni bivio' });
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
    await way(page, 'Ricomincia').click();
    await expectBigTargets(page, 'confirmation');
    await cancel(page).click();
    await way(page, 'Salvataggi').click();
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
