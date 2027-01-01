/** A book in chapters played across the beginning of the second: what is taken there, and saved. */
import { expect, type Page } from '@playwright/test';
import {
  expectAccessible,
  expectDrawn,
  keptForOffline,
  readTheQuestion,
  savedGame,
  tabTo,
  test,
} from './fixtures';
import { startSite } from './site';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const article = (page: Page) => page.getByRole('article');
const sheet = (page: Page) => page.getByRole('complementary', { name: 'Scheda del personaggio' });
const saves = (page: Page) => page.getByRole('dialog', { name: 'Salvataggi' });

test.use({ locale: 'it-IT', viewport: { width: 1280, height: 900 } });

/** The device has the game at this page: until then, a page left at once would lose the step. */
const expectSavedAt = (page: Page, section: string) =>
  expect
    .poll(async () => {
      const game = await savedGame(page, 'night-ferry');
      return game && (JSON.parse(game) as { state: { sectionId: string } }).state.sectionId;
    })
    .toBe(section);

const STOP = 'Per oggi basta';
const GO_ON = 'Continua';
const BOOK = '#/book/night-ferry';

/** From the page of the book to the last page of the first chapter, in the evening. */
async function onThePier(page: Page) {
  await button(page, 'Comincia a leggere').click();
  await page.getByRole('textbox', { name: 'La tua risposta' }).fill('Ada');
  await button(page, 'Conferma').click();
  for (const label of ['Fatti prestare i soldi del biglietto', 'Aspetta la sera di lunedì']) {
    await button(page, label).click();
  }
}

/** The pause, as whoever reads it finds it: it hears no pointer at first. */
async function atThePause(page: Page) {
  await button(page, 'Sali a bordo').click();
  await expect(article(page)).toContainText('Fine del capitolo «La riva»');
  await readTheQuestion(page);
}

/** On the island only the name, the ticket and whether there is a debt have been brought. */
async function expectOnTheIsland(page: Page, warmth: number) {
  await expect(article(page)).toContainText("L'isola è buia, Ada.");
  await expect(article(page)).toContainText('Qualcuno sa che hai un debito.');
  await expect(sheet(page)).toContainText(`Calore${warmth} su 5`);
  await expect(sheet(page)).toContainText('Debito1 su 4');
  await expect(sheet(page)).toContainText('un biglietto');
  await expect(sheet(page)).not.toContainText('lanterna', { ignoreCase: true });
}

test('a new chapter begins with what it carries, and goes on after saving and reloading', async ({
  page,
}) => {
  await page.goto('./?seed=5#/book/night-ferry');
  await button(page, 'Comincia a leggere').click();
  await page.getByRole('textbox', { name: 'La tua risposta' }).fill('Ada');
  await button(page, 'Conferma').click();
  for (const label of [
    'Fatti prestare i soldi del biglietto',
    'Fatti prestare i soldi del biglietto',
    'Prendi la lanterna',
    'Aspetta la sera di lunedì',
  ]) {
    await button(page, label).click();
  }
  await expect(article(page)).toContainText('Devi 2 monete.');
  await expect(page.getByText('lunedì 14 ottobre, sera', { exact: true })).toBeVisible();
  await expect(sheet(page)).toContainText('Calore3 su 5');
  await expect(sheet(page)).toContainText('Debito2 su 4');
  await expect(sheet(page)).toContainText('una lanterna');

  await atThePause(page);
  await button(page, GO_ON).click();
  await expect(article(page).getByRole('heading', { name: "L'isola" })).toBeVisible();
  await expectOnTheIsland(page, 5);
  await expectAccessible(page, 'the first page of a chapter');

  // Closed and opened again, the game goes on from here.
  await expectSavedAt(page, 'landing');
  await page.reload();
  await expectOnTheIsland(page, 5);

  await button(page, 'Salvataggi').click();
  await saves(page).getByRole('textbox', { name: 'Nome del salvataggio' }).fill('Sbarco');
  await saves(page).getByRole('button', { name: 'Salva', exact: true }).click();
  await expect(saves(page).getByRole('button', { name: 'Carica “Sbarco”' })).toBeVisible();
  await page.keyboard.press('Escape');

  await button(page, 'Sali fino al faro e torna').click();
  await expectOnTheIsland(page, 4);
  await button(page, 'Mostra il biglietto').click();
  await expect(article(page)).toContainText('La porta era aperta.');

  await expectSavedAt(page, 'home');
  await page.reload();
  await button(page, 'Salvataggi').click();
  await saves(page).getByRole('button', { name: 'Carica “Sbarco”' }).click();
  await expectOnTheIsland(page, 5);
  await button(page, 'Cerca lavoro').click();
  await expect(article(page)).toContainText('Le reti sono da rammendare.');
});

test('at the end of a chapter the reader stops for today and takes it up again', async ({
  page,
}) => {
  await page.goto(`./?seed=5${BOOK}`);
  await onThePier(page);
  await atThePause(page);
  await expect(article(page)).toBeFocused();
  await expect(article(page)).toContainText('La partita è salvata');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await expectAccessible(page, `the end of a chapter, ${colorScheme}`);
  }
  await page.setViewportSize({ width: 320, height: 568 });
  await expectAccessible(page, 'the end of a chapter on a narrow screen');
  await page.setViewportSize({ width: 1280, height: 900 });

  await button(page, STOP).click();
  await expect(page).toHaveURL(new RegExp(`${BOOK}$`));
  await expect(page.getByText("Capitolo in corso: «L'isola»")).toBeVisible();
  await expectAccessible(page, 'the page of a book with a chapter in progress');

  // Another day.
  await expectSavedAt(page, 'landing');
  await page.goto('about:blank');
  await page.goto(`./${BOOK}`);
  await button(page, 'Continua a leggere').click();
  await expect(article(page).getByRole('heading', { name: "L'isola" })).toBeVisible();
  await expectOnTheIsland(page, 5);
  await expect(button(page, STOP)).toHaveCount(0);
});

test('the end of a chapter is gone through with the keyboard, and is not there after a reload', async ({
  page,
}) => {
  await page.goto(`./?seed=5${BOOK}`);
  await onThePier(page);
  await atThePause(page);
  await tabTo(page, button(page, GO_ON));
  await page.keyboard.press('Enter');
  await expect(article(page)).toBeFocused();
  await expectOnTheIsland(page, 5);

  await page.goto(`./?seed=5${BOOK}`);
  await button(page, 'Ricomincia').click();
  await readTheQuestion(page);
  await button(page, 'Ricomincia e tieni le scoperte').click();
  await page.getByRole('textbox', { name: 'La tua risposta' }).fill('Ada');
  await button(page, 'Conferma').click();
  await button(page, 'Fatti prestare i soldi del biglietto').click();
  await button(page, 'Aspetta la sera di lunedì').click();
  await atThePause(page);
  await expectSavedAt(page, 'landing');
  await page.reload();
  await expectOnTheIsland(page, 5);
  await expect(button(page, STOP)).toHaveCount(0);
});

test.describe('by touch', () => {
  test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

  test('the second tap of the one that ends a chapter answers nothing', async ({ page }) => {
    await page.goto(`./?seed=5${BOOK}`);
    await onThePier(page);
    await button(page, 'Sali a bordo').tap();
    for (const name of [STOP, GO_ON]) {
      const at = await button(page, name).boundingBox();
      await page.touchscreen.tap((at?.x ?? 0) + 20, (at?.y ?? 0) + 20);
    }
    await expect(button(page, STOP)).toBeVisible();
    await page.waitForTimeout(700);
    await button(page, GO_ON).tap();
    await expect(article(page)).toContainText("L'isola è buia, Ada.");
  });
});

test.describe('on a device that keeps the app', () => {
  test('a chapter is ended, left and taken up again with no network', async ({ page }) => {
    const site = await startSite();
    try {
      await page.goto(`${site.address}?seed=5${BOOK}`);
      await keptForOffline(page);
      await expect(page.getByText(/si legge anche senza rete/)).toBeVisible();
      site.down(true);
      await onThePier(page);
      await atThePause(page);
      await button(page, STOP).click();
      await expectSavedAt(page, 'landing');
      await page.reload();
      await expect(page.getByText("Capitolo in corso: «L'isola»")).toBeVisible();
      await button(page, 'Continua a leggere').click();
      await expectOnTheIsland(page, 5);
    } finally {
      await site.close();
    }
  });

  test('a new version taken at the end of a chapter leads to the next one', async ({ page }) => {
    const site = await startSite();
    try {
      await page.goto(`${site.address}?seed=5${BOOK}`);
      await keptForOffline(page);
      await onThePier(page);
      await atThePause(page);
      await expectSavedAt(page, 'landing');
      const before = await savedGame(page, 'night-ferry');
      site.publish(process.env.BIVIO_NEXT_BUILD as string);
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await button(page, 'Ricarica').click();

      await expect(page.locator('html')).toHaveAttribute('data-build', 'next');
      await expectOnTheIsland(page, 5);
      expect(await savedGame(page, 'night-ferry')).toBe(before);
    } finally {
      await site.close();
    }
  });
});

test.describe('a picture book in chapters', () => {
  test.use({ serviceWorkers: 'block' });

  /** The invented picture book, cut in two where the child comes to the pond. */
  async function cut(page: Page, words: Record<string, string> = {}) {
    await page.route(/\/books\/acorn-hunt\.[^/]*\.json$/, async (route) => {
      const response = await route.fetch();
      const book = await response.json();
      for (const [name, section] of Object.entries<{ chapter?: string }>(book.story.sections)) {
        section.chapter = ['meadow', 'leaf'].includes(name) ? 'wood' : 'water';
      }
      book.story.chapters = [
        { id: 'wood', titleKey: 'chapter.wood', start: 'meadow' },
        { id: 'water', titleKey: 'chapter.water', start: 'pond', carries: { items: ['acorn'] } },
      ];
      Object.assign(book.locales.it, {
        'chapter.wood': 'Nel bosco',
        'chapter.water': 'Allo stagno',
        ...words,
      });
      await route.fulfill({ response, json: book });
    });
    await page.goto('./#/book/acorn-hunt');
    await button(page, 'Comincia a leggere').click();
    await page.locator('button.way').first().click();
    await page.locator('button.way').first().click();
    await readTheQuestion(page);
  }

  for (const [width, height] of [
    [360, 640],
    [320, 568],
    [844, 390],
    [1280, 800],
  ] as const) {
    test(`ends one with a picture, two lines and two large keys, at ${width} × ${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await cut(page);

      await expect(article(page).locator('p')).toHaveText([
        'Il capitolo è finito.',
        'La storia continua.',
      ]);
      await expectDrawn(page.locator('img.scene'));
      // Still the picture of the page just read.
      await expect(page.locator('img.scene')).toHaveAttribute(
        'alt',
        'Una ghianda sotto la foglia.',
      );
      const keys = page.locator('button.way');
      await expect(keys).toHaveText([GO_ON, STOP]);
      for (const box of await keys.evaluateAll((all) =>
        all.map((key) => key.getBoundingClientRect().toJSON()),
      )) {
        expect(box.height).toBeGreaterThanOrEqual(48);
        expect(box.bottom, 'seen without scrolling').toBeLessThanOrEqual(height);
      }
      await expect(button(page, STOP)).toHaveCSS('text-transform', 'uppercase');
      await expectAccessible(page, `the end of a chapter in a picture book, ${width}`);

      await keys.first().click();
      await expect(article(page).getByRole('heading', { name: 'Allo stagno' })).toBeVisible();
      await expectAccessible(page, `the beginning of a chapter in a picture book, ${width}`);
    });
  }

  test('ends one in its own words, and lets the child stop', async ({ page }) => {
    await cut(page, { 'ui.chapter.end': 'Tilla fa un pisolino.', 'ui.chapter.stop': 'Buonanotte' });
    await expect(article(page).locator('p')).toHaveText(['Tilla fa un pisolino.']);
    await button(page, 'Buonanotte').click();
    await expect(page.getByText('Capitolo in corso: «Allo stagno»')).toBeVisible();
    await button(page, 'Continua a leggere').click();
    await expect(article(page).getByRole('heading', { name: 'Allo stagno' })).toBeVisible();
  });
});

test.describe('a book written for a newer version of the app', () => {
  test.use({ serviceWorkers: 'block' });

  test('says so, and offers to load the page again', async ({ page }) => {
    await page.route(/\/books\/night-ferry\.[^/]*\.json$/, async (route) => {
      const response = await route.fetch();
      const book = await response.json();
      book.story.chapters[1].weather = 'rain';
      await route.fulfill({ response, json: book });
    });
    await page.goto('./#/book/night-ferry');

    await expect(page.getByRole('alert')).toHaveText(
      'Per leggere questo libro serve una versione più recente di Bivio. ' +
        'Ricarica la pagina per aggiornare.',
    );
    await expectAccessible(page, 'a book that needs a newer app');
    await page.unrouteAll();
    await button(page, 'Ricarica').click();
    await expect(button(page, 'Comincia a leggere')).toBeVisible();
  });
});
