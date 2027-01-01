/** Starting a book again from the reading: keeping what was found, or from nothing. */
import { expect, type Page } from '@playwright/test';
import { expectAccessible, READ, Reading, tabTo, test, ui, readTheQuestion } from './fixtures';

const FROM_NOTHING = { it: 'Ricomincia da zero', en: 'Start from nothing' };
const KEEPING = {
  it: 'Ricomincia e tieni le scoperte',
  en: 'Start again and keep your discoveries',
};
const MAP = { it: ['Mappa', 'Elenco'], en: ['Map', 'List'] } as const;
/** The road from the gate to the shed, through several parts of the grounds. */
const TO_THE_SHED = 'answer:Ada read go ferns scarf vent roll down shed';

/** What the map lists, the panel closed again after. */
async function mapOf(page: Page, language: 'it' | 'en'): Promise<string> {
  const [open, list] = MAP[language];
  await page.getByRole('button', { name: open, exact: true }).click();
  const panel = page.getByRole('dialog', { name: open });
  await panel.getByRole('button', { name: list }).click();
  const listed = await panel.innerText();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  return listed;
}

/** A first page seen and a road walked: what the map showed at the start. */
async function walked(reading: Reading): Promise<string> {
  const { page, language } = reading;
  await page.goto(`./?seed=5${READ.replace('/read', '')}`);
  await page.getByRole('button', { name: ui[language].start }).click();
  await reading.expectPage();
  const first = await mapOf(page, language);
  await reading.play(TO_THE_SHED);
  await reading.expectSaved();
  return first;
}

for (const language of ['it', 'en'] as const) {
  test.describe(`on a phone, in ${language}`, () => {
    test.use({
      locale: language === 'it' ? 'it-IT' : 'en-GB',
      viewport: { width: 320, height: 640 },
    });

    test('from nothing the map is as it was at first, also after a reload', async ({ page }) => {
      const reading = new Reading(page, language, 5);
      const first = await walked(reading);
      const restart = page.getByRole('button', { name: ui[language].restart, exact: true });

      await restart.click();
      const question = page.getByRole('dialog');
      await expect(question.getByRole('button', { name: ui[language].keep })).toBeFocused();
      await expectAccessible(page, 'the question of a new start');
      await page.keyboard.press('Escape');
      await expect(question).toBeHidden();
      await expect(restart).toBeFocused();

      await page.keyboard.press('Enter');
      await tabTo(page, question.getByRole('button', { name: FROM_NOTHING[language] }));
      await page.keyboard.press('Enter');

      const fresh = new Reading(page, language, 5);
      await fresh.expectPage();
      expect(await mapOf(page, language)).toBe(first);
      // The new game is written before it is shown.
      await page.reload();
      await fresh.expectPage();
      expect(await mapOf(page, language)).toBe(first);
    });
  });
}

test.describe('keeping what was found', () => {
  test.use({ locale: 'it-IT' });

  test('the map still shows the places of the game given up', async ({ page }) => {
    const reading = new Reading(page, 'it', 5);
    const first = await walked(reading);

    await page.getByRole('button', { name: ui.it.restart, exact: true }).click();
    await readTheQuestion(page);
    await page.getByRole('dialog').getByRole('button', { name: KEEPING.it }).click();

    const fresh = new Reading(page, 'it', 5);
    await fresh.expectPage();
    const listed = await mapOf(page, 'it');
    expect(listed).not.toBe(first);
    expect(listed).toContain('Il capanno · vista in una partita precedente');
    expect(listed).toContain('La stufetta');
  });
});
