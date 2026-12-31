/** A book in chapters played across the beginning of the second: what is taken there, and saved. */
import { expect, type Page } from '@playwright/test';
import { expectAccessible, savedGame, test } from './fixtures';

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
  ]) {
    await button(page, label).click();
  }
  await expect(sheet(page)).toContainText('Calore3 su 5');
  await expect(sheet(page)).toContainText('Debito2 su 4');
  await expect(sheet(page)).toContainText('una lanterna');

  await button(page, 'Sali a bordo').click();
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
