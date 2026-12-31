/**
 * Finding a book in the library and reading one made for a beginning reader: the picture layout and
 * the capitals. The book is the invented one of the tests, `books/acorn-hunt`.
 */
import { expect, type Locator, type Page } from '@playwright/test';
import { expectAccessible, expectDrawn, keptForOffline, test } from './fixtures';
import { startSite } from './site';

const ID = 'acorn-hunt';
const TITLE = 'Tilla e la ghianda';

const entry = (page: Page) =>
  page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: TITLE }) });
const genre = (page: Page) => page.getByRole('combobox', { name: 'Genere' });
const age = (page: Page) => page.getByRole('combobox', { name: 'Età di chi legge' });
const way = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const picture = (page: Page) => page.locator('img.scene');

const transform = (locator: Locator) =>
  locator.evaluate((element) => getComputedStyle(element).textTransform);

async function open(page: Page): Promise<void> {
  await entry(page).getByRole('link').click();
  await way(page, 'Comincia a leggere').click();
  await expect(page.getByRole('article')).toBeVisible();
}

/** Every way of the page is tall enough for a small finger and apart from the next. */
async function expectBigChoices(page: Page): Promise<void> {
  const boxes = await page
    .getByRole('navigation')
    .locator('button.way')
    .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().toJSON()));
  expect(boxes.length).toBeGreaterThan(0);
  boxes.forEach((box, index) => {
    expect(box.height).toBeGreaterThanOrEqual(48);
    const above = boxes[index - 1];
    if (above) {
      expect(box.top - above.bottom).toBeGreaterThanOrEqual(8);
    }
  });
}

test.describe('the library', () => {
  test.use({ locale: 'it-IT' });

  test('narrows by genre and age, keeps the choice and follows back and forward', async ({
    page,
  }) => {
    await page.goto('./');
    await genre(page).selectOption('humour');
    await age(page).selectOption('3');
    await expect(entry(page)).toBeVisible();
    await expect(page).toHaveURL(/#\/\?genre=humour&age=3$/);
    await expect(entry(page).getByRole('list', { name: 'In breve' })).toContainText('Da 5 anni');

    await page.goBack();
    await expect(age(page)).toHaveValue('');
    await page.goForward();
    await expect(age(page)).toHaveValue('3');

    // Another visit, from the bare address.
    await page.goto('about:blank');
    await page.goto('./');
    await expect(genre(page)).toHaveValue('humour');
    await expect(age(page)).toHaveValue('3');

    await entry(page).getByRole('link').click();
    await page.getByRole('link', { name: 'Libreria' }).click();
    await expect(page).toHaveURL(/#\/\?genre=humour&age=3$/);
  });
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} colours`, () => {
    test.use({
      colorScheme,
      locale: 'it-IT',
      viewport: { width: 320, height: 700 },
      contextOptions: { reducedMotion: 'reduce' },
    });

    test('a picture book is found, read to an ending and has no accessibility problem', async ({
      page,
    }) => {
      await page.goto('./');
      await genre(page).selectOption('everyday-life');
      await expectAccessible(page, 'library with filters');
      await open(page);

      await expectDrawn(picture(page));
      await expectBigChoices(page);
      // No abilities, nothing carried yet and no map: only what the book uses is offered.
      await expect(way(page, 'Mappa')).toHaveCount(0);
      expect(await transform(page.getByRole('article'))).toBe('uppercase');
      expect(await transform(way(page, 'Vai allo stagno'))).toBe('uppercase');
      expect(await transform(way(page, 'Per i grandi'))).toBe('none');
      // Only the presentation changes: the words are the ones written.
      await expect(page.getByRole('article')).toHaveText('Tilla è nel prato. Ha fame.', {
        useInnerText: false,
      });
      const [pictureBox, pageBox, toolsBox] = await Promise.all(
        [picture(page), page.getByRole('article'), page.locator('.tools')].map((at) =>
          at.boundingBox(),
        ),
      );
      expect(pictureBox?.y).toBeLessThan(pageBox?.y ?? 0);
      expect(pageBox?.y).toBeLessThan(toolsBox?.y ?? 0);
      await expectAccessible(page, 'picture page');

      await way(page, 'Guarda sotto la foglia').click();
      await expect(page.getByRole('article')).toBeFocused();
      await way(page, 'Vai allo stagno').click();
      await expectBigChoices(page);
      await way(page, 'Regala la ghianda al pesce').click();
      await expect(page.getByText('Un nuovo amico')).toBeVisible();
      await expectAccessible(page, 'ending of a picture book');
    });
  });
}

test.describe('a picture book', () => {
  test.use({ locale: 'it-IT', viewport: { width: 320, height: 700 } });

  test('shows a closed way in capitals and grows with the text of the reader', async ({ page }) => {
    await page.goto(`./#/book/${ID}`);
    await way(page, 'Comincia a leggere').click();
    await way(page, 'Vai allo stagno').click();
    const locked = page.getByText('Ti serve una ghianda.');
    await expect(locked).toBeVisible();
    expect(await transform(locked)).toBe('uppercase');

    const size = () =>
      page
        .getByRole('article')
        .evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
    const before = await size();
    await page.addStyleTag({ content: 'html { font-size: 200% }' });
    expect(await size()).toBeCloseTo(before * 2, 0);
    // The book only: the bar above it, shared by every book, is not wrapped at this size.
    const widest = await page.evaluate(() =>
      Math.max(
        ...[...document.querySelectorAll('main *')].map((one) => one.getBoundingClientRect().right),
      ),
    );
    expect(widest, 'sideways scrolling with large text').toBeLessThanOrEqual(320);
  });

  test('is read with no network, its pictures included', async ({ context, page }) => {
    const site = await startSite();
    try {
      await page.goto(site.address);
      await keptForOffline(page);
      await page.goto(`${site.address}#/book/${ID}`);
      await expect(page.getByText(/Questo libro è su questo dispositivo/)).toBeVisible();
      site.down(true);
      await context.setOffline(true);
      await page.reload();

      await way(page, 'Comincia a leggere').click();
      await expectDrawn(picture(page));
      await way(page, 'Guarda sotto la foglia').click();
      await expectDrawn(picture(page));
    } finally {
      await site.close();
    }
  });
});
