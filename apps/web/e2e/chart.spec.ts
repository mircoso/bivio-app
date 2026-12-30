/** The geographic map of the invented town, and its pages with their choices in groups. */
import { expect, type Page } from '@playwright/test';
import { expectAccessible, expectDrawn, tabTo, test } from './fixtures';

const TOWN = './?seed=5#/book/town-walk';
/** Words and ids of the places a reader may not have reached. */
const PLACES = ['La torre', 'Il frutteto', 'La cantina'];
const IDS = ['tower', 'orchard', 'cellar'];

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const map = (page: Page) => page.getByRole('dialog', { name: 'Mappa' });
const items = (page: Page, name: string) =>
  map(page).getByRole('list', { name }).getByRole('listitem');

async function go(page: Page, ...labels: string[]) {
  for (const label of labels) {
    await button(page, label).click();
  }
}

async function start(page: Page) {
  await page.goto(TOWN);
  await button(page, 'Comincia a leggere').click();
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} colours`, () => {
    test.use({ locale: 'it-IT', colorScheme, viewport: { width: 320, height: 640 } });

    test('the map shows where the reader has been, and nothing of the other places', async ({
      page,
    }) => {
      await start(page);
      await go(page, 'Vai al forno', 'Torna in piazza', 'Mappa');

      await expectDrawn(map(page).getByRole('img'));
      await expect(items(page, 'Questa partita')).toHaveText(['La piazza · sei qui', 'Il forno']);
      await expect(items(page, 'Vie')).toHaveText(['La piazza – Il forno · percorsa']);
      await expect(map(page).locator('.chart-place')).toHaveCount(2);
      const whole = await page.content();
      for (const unseen of PLACES) {
        expect(whole).not.toContain(unseen);
      }
      const drawn = await map(page).evaluate((panel) => panel.outerHTML);
      for (const id of IDS) {
        expect(drawn).not.toContain(id);
      }
      // What a screen reader is given.
      const spoken = await map(page).ariaSnapshot();
      for (const unseen of PLACES) {
        expect(spoken).not.toContain(unseen);
      }
      await expectAccessible(page, 'the map of the town');

      await button(page, 'Elenco').click();
      await expectAccessible(page, 'the map as a list');
    });
  });
}

test.describe('on a phone', () => {
  test.use({ locale: 'it-IT', viewport: { width: 320, height: 640 } });

  test('the map is opened, moved and closed with the keyboard', async ({ page }) => {
    await start(page);
    await go(page, 'Vai al forno');
    await expect(page.getByRole('article')).toContainText('odore di pane');

    await page.keyboard.press('Alt+m');
    await expect(map(page)).toBeVisible();
    const picture = map(page).getByRole('img');
    await expectDrawn(picture);
    const width = () => picture.evaluate((image) => image.getBoundingClientRect().width);
    const fitted = await width();
    await tabTo(page, button(page, 'Ingrandisci'));
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    expect(await width()).toBeCloseTo(fitted * 2, 0);

    // The place of the reader is in the middle of what can be seen of the map.
    const drawing = map(page).getByRole('group', { name: 'Disegno della mappa' });
    await drawing.evaluate((box) => box.scrollTo(box.scrollWidth, box.scrollHeight));
    await tabTo(page, button(page, 'Centra su di me'));
    await page.keyboard.press('Enter');
    const here = map(page).locator('.chart-place[data-here] .chart-dot');
    const inside = async () => {
      const [dot, box] = [await here.boundingBox(), await drawing.boundingBox()];
      return (
        !!dot &&
        !!box &&
        dot.x >= box.x &&
        dot.x + dot.width <= box.x + box.width &&
        dot.y >= box.y &&
        dot.y + dot.height <= box.y + box.height
      );
    };
    await expect.poll(inside).toBe(true);

    // The map scrolls with the arrows once it has the focus.
    await tabTo(page, drawing);
    const left = () => drawing.evaluate((box) => box.scrollLeft);
    const at = await left();
    await page.keyboard.press('ArrowRight');
    await expect.poll(left).toBeGreaterThan(at);
    await expectAccessible(page, 'the map of the town, enlarged');

    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('the choices of a page come under their headings', async ({ page }) => {
    await start(page);

    const where = page.getByRole('list', { name: 'Dove andare' });
    await expect(where.getByRole('button')).toHaveText([
      'Vai al forno',
      'Vai alla torre',
      'Vai al frutteto',
    ]);
    const look = page.getByRole('list', { name: 'Cosa guardare' });
    await expect(page.getByRole('heading', { level: 2, name: 'Dove andare' })).toBeVisible();
    await expect(look.getByRole('button')).toHaveText(['Leggi il cartello']);
    await expect(button(page, 'Torna a casa')).toBeVisible();
    await expectAccessible(page, 'choices in groups');

    await tabTo(page, button(page, 'Leggi il cartello'));
    await page.keyboard.press('Enter');
    await go(page, 'Torna in piazza');
    // The way the notice closes is no longer offered.
    await expect(where.getByRole('button')).toHaveText(['Vai al forno', 'Vai alla torre']);
  });
});
