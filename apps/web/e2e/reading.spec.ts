import { expect } from '@playwright/test';
import {
  ABOUT,
  bookEntry,
  READ,
  Reading,
  tabTo,
  test,
  TO_THE_BLOOM,
  ui,
  type Language,
} from './fixtures';

const runs: { language: Language; locale: string; viewport: { width: number; height: number } }[] =
  [
    { language: 'it', locale: 'it-IT', viewport: { width: 1280, height: 800 } },
    { language: 'en', locale: 'en-GB', viewport: { width: 390, height: 844 } },
  ];

for (const { language, locale, viewport } of runs) {
  test.describe(`in ${language} at ${viewport.width}px`, () => {
    test.use({ locale, viewport });

    test('a book is read from the library to an ending', async ({ page }) => {
      const words = ui[language];
      const reading = new Reading(page, language, 5);
      await page.goto('./?seed=5');

      await bookEntry(page, language).getByRole('link').click();
      await page.getByRole('button', { name: words.start }).click();
      await reading.expectPage();
      await reading.play(TO_THE_BLOOM);

      expect(reading.ending).not.toBe('');
      await expect(page.getByText(reading.ending, { exact: false }).last()).toBeVisible();
      await expect(page.getByRole('button', { name: words.restart })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', language);
    });
  });
}

test.describe('saved games', () => {
  test.use({ locale: 'it-IT' });

  test('a reload resumes the same page, sheet and dice', async ({ page }) => {
    const reading = new Reading(page, 'it', 5);
    const [before, after] = [TO_THE_BLOOM.split(' ').slice(0, 7), TO_THE_BLOOM.split(' ').slice(7)];
    await page.goto(`./?seed=5${ABOUT}`);
    await page.getByRole('button', { name: ui.it.start }).click();
    await reading.play(before.join(' '));
    const sheet = page.getByRole('complementary', { name: ui.it.sheet });
    const shown = [await reading.article.innerText(), await sheet.innerText()];

    await reading.expectSaved();
    // Another seed in the address changes nothing for a game already started.
    await page.goto(`./?seed=99${READ}`);
    await page.reload();

    await reading.expectPage();
    expect([await reading.article.innerText(), await sheet.innerText()]).toEqual(shown);
    // The dice go on falling as they would have, to the same ending.
    await reading.play(after.join(' '));
    await expect(page.getByText(reading.ending, { exact: false }).last()).toBeVisible();

    // A game that has ended is not one to continue.
    await page.getByRole('link', { name: 'Libreria' }).first().click();
    await expect(bookEntry(page, 'it').getByRole('link', { name: 'Leggi' })).toBeVisible();
  });

  test('a second tab left open loses neither what was found nor the newer game', async ({
    context,
    page,
  }) => {
    const first = new Reading(page, 'it', 1);
    await page.goto(`./?seed=1${ABOUT}`);
    await page.getByRole('button', { name: ui.it.start }).click();
    await first.play('answer:Ada');

    const other = await context.newPage();
    const second = new Reading(other, 'it', 1);
    second.follow('answer:Ada');
    await other.goto(`./?seed=1${READ}`);
    await second.play('go shed blanket back wrap wait');

    // The first tab still shows the page it had.
    await page.locator('button.way').first().click();
    await expect(page.getByRole('alert')).toContainText('un’altra scheda');
    await page.getByRole('button', { name: 'Carica la partita salvata' }).click();
    await expect(page.getByText(second.ending, { exact: false }).last()).toBeVisible();

    const endings = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const open = indexedDB.open('bivio');
          open.onsuccess = () => {
            const request = open.result.transaction('memory').objectStore('memory');
            const get = request.get('glasshouse-night');
            get.onsuccess = () =>
              resolve((JSON.parse(get.result) as { memory: { endings: string[] } }).memory.endings);
          };
        }),
    );
    expect(endings).toEqual(['leaves']);
  });
});

test.describe('with the keyboard only', () => {
  test.use({ locale: 'en-GB', viewport: { width: 390, height: 844 } });

  test('a book is read to an ending', async ({ page }) => {
    const reading = new Reading(page, 'en', 1);
    await page.goto('./?seed=1');

    await tabTo(page, bookEntry(page, 'en').getByRole('link'));
    await page.keyboard.press('Enter');
    await tabTo(page, page.getByRole('button', { name: ui.en.start }));
    await page.keyboard.press('Enter');
    await reading.play('answer:Ada go shed', 'keyboard');

    // The sheet opens and closes, and giving up asks first.
    const toggle = page.getByRole('button', { name: ui.en.sheet });
    await tabTo(page, toggle);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('complementary', { name: ui.en.sheet })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('complementary', { name: ui.en.sheet })).toBeHidden();

    const restart = page.getByRole('button', { name: ui.en.restart });
    await tabTo(page, restart);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('button', { name: ui.en.keep })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(restart).toBeFocused();

    await reading.play('blanket back wrap wait', 'keyboard');
    await expect(page.getByText(reading.ending, { exact: false }).last()).toBeVisible();
  });
});
