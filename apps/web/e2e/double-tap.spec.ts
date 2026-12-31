/**
 * A question comes up where the reader has just pressed: the second press of a double tap lands on
 * it, and must answer nothing.
 */
import { expect, type Locator, type Page } from '@playwright/test';
import { ABOUT, Reading, savedGame, test, ui } from './fixtures';

/** A short road to an ending. */
const TO_AN_ENDING = 'answer:Ada go shed blanket back wrap wait';
const FROM_NOTHING = 'Ricomincia da zero';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

/** The page of the book, after an ending: what was found is listed, and can be given up. */
async function finished(page: Page): Promise<string> {
  const reading = new Reading(page, 'it', 5);
  await page.goto(`./?seed=5${ABOUT}`);
  await button(page, ui.it.start).click();
  await reading.play(TO_AN_ENDING);
  await reading.expectSaved();
  await page.goto(`./?seed=5${ABOUT}`);
  await expect(page.getByRole('region', { name: 'Cosa hai trovato' })).toContainText(
    reading.ending,
  );
  return reading.ending;
}

/**
 * Scrolls the page until a point of the button that opens the question is where the answer that
 * forgets will come up, and returns that point.
 */
async function under(page: Page, opener: Locator, answer: string) {
  // Room to scroll either way, whatever the height of the page.
  await page.addStyleTag({ content: 'body { padding-block: 1000px }' });
  await opener.press('Enter');
  const target = await page.getByRole('dialog').getByRole('button', { name: answer }).boundingBox();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  const from = await opener.boundingBox();
  if (!target || !from) {
    throw new Error('A button that is not drawn');
  }
  const left = Math.max(target.x, from.x);
  const right = Math.min(target.x + target.width, from.x + from.width);
  expect(right - left, 'the two buttons share no column').toBeGreaterThan(4);
  const point = { x: (left + right) / 2, y: target.y + target.height / 2 };
  await page.evaluate((by) => window.scrollBy(0, by), from.y + from.height / 2 - point.y);
  const moved = await opener.boundingBox();
  expect(Math.abs((moved?.y ?? 0) + (moved?.height ?? 0) / 2 - point.y)).toBeLessThan(2);
  return point;
}

/** Longer than a question ignores the taps that follow the one that opened it. */
const afterTheTap = (page: Page) => page.waitForTimeout(700);

const PHONES = [
  [320, 568],
  [360, 740],
  [390, 844],
] as const;

test.use({ locale: 'it-IT' });

for (const [width, height] of PHONES) {
  test.describe(`${width} × ${height}, by touch`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });

    // The time between the two taps is the gesture itself.
    for (const apart of [80, 200]) {
      test(`two taps ${apart} ms apart forget nothing`, async ({ page }) => {
        const ending = await finished(page);
        const before = await savedGame(page, 'glasshouse-night');
        const point = await under(page, button(page, ui.it.start), FROM_NOTHING);

        await page.touchscreen.tap(point.x, point.y);
        await page.waitForTimeout(apart);
        await page.touchscreen.tap(point.x, point.y);

        const question = page.getByRole('dialog');
        await expect(question).toBeVisible();
        expect(await savedGame(page, 'glasshouse-night')).toBe(before);

        // A tap the reader means is taken.
        await afterTheTap(page);
        await page.touchscreen.tap(point.x, point.y);
        await expect(page.getByRole('textbox')).toBeVisible();
        await page.goto(`./?seed=5${ABOUT}`);
        await expect(page.getByText(ending)).toHaveCount(0);
      });
    }

    test('two taps on «Dimentica tutto» forget nothing', async ({ page }) => {
      const ending = await finished(page);
      const found = page.getByRole('region', { name: 'Cosa hai trovato' });
      const point = await under(page, button(page, 'Dimentica tutto'), 'Dimentica');

      await page.touchscreen.tap(point.x, point.y);
      await page.waitForTimeout(80);
      await page.touchscreen.tap(point.x, point.y);

      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(found).toContainText(ending);

      await afterTheTap(page);
      await page.touchscreen.tap(point.x, point.y);
      await expect(page.getByText(ending)).toHaveCount(0);
    });
  });

  test.describe(`${width} × ${height}, with a mouse`, () => {
    test.use({ viewport: { width, height } });

    test('a double click forgets nothing, and a click afterwards is taken', async ({ page }) => {
      await finished(page);
      const before = await savedGame(page, 'glasshouse-night');
      const point = await under(page, button(page, ui.it.start), FROM_NOTHING);

      await page.mouse.dblclick(point.x, point.y, { delay: 40 });

      await expect(page.getByRole('dialog')).toBeVisible();
      expect(await savedGame(page, 'glasshouse-night')).toBe(before);

      await afterTheTap(page);
      await page.mouse.click(point.x, point.y);
      await expect(page.getByRole('textbox')).toBeVisible();
    });
  });
}

test.describe('letters twice as large on a narrow phone', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test('the question does not scroll sideways', async ({ page }) => {
    await finished(page);
    await page.addStyleTag({ content: 'html { font-size: 200% }' });

    await button(page, ui.it.start).click();

    const question = page.getByRole('dialog');
    await expect(question).toBeVisible();
    const sideways = await question.evaluate((box) => box.scrollWidth - box.clientWidth);
    expect(sideways).toBeLessThanOrEqual(0);
  });
});
