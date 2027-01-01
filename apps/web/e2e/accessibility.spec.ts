import { expect } from '@playwright/test';
import { bookEntry, expectAccessible, Reading, test, ui, readTheQuestion } from './fixtures';

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} colours`, () => {
    // The narrowest common phone; no motion, so that nothing is measured half faded in.
    test.use({
      colorScheme,
      locale: 'it-IT',
      viewport: { width: 320, height: 700 },
      contextOptions: { reducedMotion: 'reduce' },
    });

    test('library, reader and ending have no serious accessibility problem', async ({ page }) => {
      const reading = new Reading(page, 'it', 5);
      await page.goto('./?seed=5');
      const entry = bookEntry(page, 'it');
      await expect(entry.getByRole('link')).toBeVisible();
      await expectAccessible(page, 'library');

      await entry.getByRole('link').click();
      await expect(page.getByRole('button', { name: ui.it.start })).toBeVisible();
      await expectAccessible(page, 'page of the book');
      await page.getByRole('button', { name: ui.it.start }).click();
      await expectAccessible(page, 'name input');

      await reading.play('answer:Ada read');
      await page.getByRole('button', { name: ui.it.sheet }).click();
      await expectAccessible(page, 'page with choices and sheet');

      await reading.play('go ferns scarf vent roll');
      await expectAccessible(page, 'result of a roll');

      await page.getByRole('button', { name: ui.it.restart }).click();
      await expectAccessible(page, 'confirmation');
      await readTheQuestion(page);
      await page.getByRole('button', { name: ui.it.keep }).click();

      await reading.play('down shed oil matches back boiler oil attack');
      await expectAccessible(page, 'fight');

      await reading.play('attack attack next logbook match up watch');
      await expect(page.getByText(reading.ending, { exact: false }).last()).toBeVisible();
      await expectAccessible(page, 'ending');
    });
  });
}
