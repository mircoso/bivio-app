/** The map, the saves, what has been found and the colours of the moods, in a real browser. */
import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import {
  ABOUT,
  expectAccessible,
  keptForOffline,
  Reading,
  story,
  tabTo,
  test,
  TO_THE_BLOOM,
  ui,
  keepDiscoveries,
  readTheQuestion,
} from './fixtures';
import { startSite } from './site';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const map = (page: Page) => page.getByRole('dialog', { name: 'Mappa' });
const saves = (page: Page) => page.getByRole('dialog', { name: 'Salvataggi' });
const found = (page: Page) => page.getByRole('region', { name: 'Che cosa hai trovato' });
const moves = TO_THE_BLOOM.split(' ');
const some = (from: number, to?: number) => moves.slice(from, to).join(' ');

async function begin(page: Page): Promise<Reading> {
  const reading = new Reading(page, 'it', 5);
  await page.goto(`./?seed=5${ABOUT}`);
  await button(page, ui.it.start).click();
  return reading;
}

async function save(page: Page, name: string) {
  await button(page, 'Salvataggi').click();
  await saves(page).getByRole('textbox', { name: 'Nome del salvataggio' }).fill(name);
  await button(page, 'Salva').click();
  await expect(saves(page).getByRole('button', { name: `Carica “${name}”` })).toBeVisible();
}

/** Hands the app the demo book as it was before it had a map of its own. */
async function withoutItsMap(page: Page) {
  await page.route(/\/books\/glasshouse-night\.[^/]*\.json$/, async (route) => {
    const file = (await (await route.fetch()).json()) as {
      story: { map?: unknown };
      plan?: unknown;
    };
    delete file.story.map;
    delete file.plan;
    await route.fulfill({ json: file });
  });
}

test.use({ locale: 'it-IT', contextOptions: { reducedMotion: 'reduce' } });

test.describe('the map', () => {
  for (const [width, height, sheet] of [
    [320, 640, 'the whole screen'],
    [1280, 800, 'a side of the screen'],
  ] as const) {
    test(`takes ${sheet} at ${width}px and leaves the page where it was`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const reading = await begin(page);
      await reading.play(some(0, 4));
      await page.evaluate(() => window.scrollTo(0, 120));
      const scrolled = await page.evaluate(() => window.scrollY);
      const focused = button(page, 'Mappa');
      await focused.focus();
      const before = await page.evaluate(() => window.scrollY);
      await page.keyboard.press('Enter');

      await expect(map(page)).toBeVisible();
      const box = await map(page).boundingBox();
      expect(box?.y).toBe(0);
      expect(box?.height).toBe(height);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBe(width);
      if (width < 600) {
        expect(box?.width).toBe(width);
      } else {
        expect(box?.width).toBeLessThanOrEqual(width / 2);
      }

      await page.keyboard.press('Escape');

      await expect(map(page)).toHaveCount(0);
      await expect(focused).toBeFocused();
      expect(await page.evaluate(() => window.scrollY)).toBe(before);
      expect(scrolled).toBeGreaterThanOrEqual(0);
    });
  }

  // A book with no map of its own has the road gone through drawn for it.
  test.describe('of a book that draws none', () => {
    // The book is handed over by the test: a worker would answer before it could.
    test.use({ serviceWorkers: 'block' });

    test('draws the places apart, and brings the current one into view', async ({ page }) => {
      await withoutItsMap(page);
      await page.setViewportSize({ width: 320, height: 640 });
      const reading = await begin(page);
      await reading.play(TO_THE_BLOOM.split(' ').slice(0, 19).join(' '));
      await page.keyboard.press('Alt+KeyM');

      const places = map(page).locator('.map-place');
      const boxes = await places.evaluateAll((all) =>
        all.map((place) => place.getBoundingClientRect().toJSON() as DOMRect),
      );
      expect(boxes.length).toBeGreaterThan(8);
      for (const [i, one] of boxes.entries()) {
        for (const other of boxes.slice(i + 1)) {
          const apart =
            one.right <= other.left ||
            other.right <= one.left ||
            one.bottom <= other.top ||
            other.bottom <= one.top;
          expect(apart).toBe(true);
        }
      }
      const drawing = map(page).getByRole('group', { name: 'Disegno della mappa' });
      await drawing.evaluate((element) => element.scrollTo(0, 0));
      await button(page, 'Centra su di me').click();
      const current = map(page).locator('.map-place[data-current="true"]');
      await expect(current).toBeInViewport({ ratio: 1 });
      // Every visited place is in the list, which is what a screen reader is given.
      await expect(map(page).getByRole('listitem')).toHaveCount(boxes.length);
    });
  });
});

test('a save is taken up again as it was, after the app is closed', async ({ page, context }) => {
  const reading = await begin(page);
  await reading.play(some(0, 6));
  const article = await reading.article.innerText();
  await save(page, 'Prima della lanterna');
  await button(page, 'Chiudi').click();
  await reading.play(some(6, 9));
  await page.close();

  const again = await context.newPage();
  await again.goto(`./?seed=5${ABOUT}`);
  await button(again, 'Salvataggi').click();
  await button(again, 'Carica “Prima della lanterna”').click();
  await readTheQuestion(again);
  await again
    .getByRole('dialog', { name: /Caricare/ })
    .getByRole('button', { name: 'Carica' })
    .click();

  await expect(saves(again)).toHaveCount(0);
  await expect(again.getByRole('article')).toHaveText(article, { useInnerText: true });
  await again.reload();
  await expect(again.getByRole('article')).toHaveText(article, { useInnerText: true });
});

test('what a game finds opens a way in the next, and is remembered until forgotten', async ({
  page,
}) => {
  const first = await begin(page);
  await first.play('answer:Ada go shed blanket back wrap wait');
  const leaves = first.ending;
  await page.goto(`./?seed=5${ABOUT}`);
  await expect(found(page)).toContainText(leaves);
  await expect(found(page)).not.toContainText('lettera');

  await button(page, ui.it.start).click();
  await readTheQuestion(page);
  await keepDiscoveries(page).click();
  const second = new Reading(page, 'it', 5);
  second.remember({ endings: ['leaves'] });
  await second.play('answer:Ada pot go trapdoor tap plant');

  await page.goto(`./?seed=5${ABOUT}`);
  await expect(found(page)).toContainText(second.ending);
  await expect(found(page)).toContainText(leaves);
  await expect(found(page).getByRole('heading', { name: 'Segreti' })).toBeVisible();

  await button(page, 'Dimentica tutto').click();
  await readTheQuestion(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Dimentica', exact: true }).click();

  await expect(found(page)).not.toContainText(leaves);
  await page.reload();
  await expect(found(page)).not.toContainText(leaves);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} colours`, () => {
    test.use({ colorScheme, viewport: { width: 320, height: 700 } });

    const paper = (mood: string) => story.themes[mood]?.[colorScheme].paper as string;
    const rgb = (colour: string) =>
      `rgb(${[1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16)).join(', ')})`;

    test('each mood of the book has its colours, readable, on the panels too', async ({ page }) => {
      const reading = await begin(page);
      const seen = new Set<string>();
      for (const move of moves) {
        await reading.play(move);
        const mood = await reading.article.getAttribute('data-mood');
        if (mood && !seen.has(mood)) {
          seen.add(mood);
          await expect(page.locator('body')).toHaveCSS('background-color', rgb(paper(mood)));
          await expectAccessible(page, `page in the mood ${mood}`);
          await button(page, ui.it.sheet).click();
          await expectAccessible(page, `sheet in the mood ${mood}`);
          await button(page, 'Chiudi la scheda').click();
        }
      }
      expect([...seen].sort()).toEqual([...story.moods].sort());
    });

    test('map, saves and what was found have no serious accessibility problem', async ({
      page,
    }) => {
      const reading = await begin(page);
      await reading.play(some(0, 6));
      await button(page, 'Mappa').click();
      await expectAccessible(page, 'map drawn');
      await button(page, 'Elenco').click();
      await expectAccessible(page, 'map as a list');
      await button(page, 'Chiudi').click();

      await save(page, 'Uno');
      await expectAccessible(page, 'saves');
      await button(page, 'Rinomina “Uno”').click();
      await expectAccessible(page, 'renaming');
      await button(page, 'Annulla').click();
      await button(page, 'Elimina “Uno”').click();
      await expectAccessible(page, 'question over the saves');
      await page.keyboard.press('Escape');
      await expect(saves(page)).toBeVisible();

      await page.goto(`./?seed=5${ABOUT}`);
      await expect(found(page)).toBeVisible();
      await expectAccessible(page, 'page of the book');
      await button(page, 'Dimentica tutto').click();
      await expectAccessible(page, 'question before forgetting');
    });
  });
}

test('the keyboard alone opens, uses and leaves every panel', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const reading = await begin(page);
  await reading.play('answer:Ada read', 'keyboard');

  await tabTo(page, button(page, 'Mappa'));
  await page.keyboard.press('Enter');
  for (const name of ['Elenco', 'Disegno', 'Centra su di me', 'Ingrandisci', 'Riduci']) {
    await tabTo(page, button(page, name));
    await page.keyboard.press('Enter');
  }
  await tabTo(page, map(page).getByRole('group'));
  await page.keyboard.press('Escape');
  await expect(button(page, 'Mappa')).toBeFocused();

  await tabTo(page, button(page, 'Salvataggi'));
  await page.keyboard.press('Enter');
  await tabTo(page, saves(page).getByRole('textbox'));
  await page.keyboard.type('Con la tastiera');
  await page.keyboard.press('Enter');
  await tabTo(page, button(page, 'Rinomina “Con la tastiera”'));
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Rinominato');
  await page.keyboard.press('Enter');
  await tabTo(page, button(page, 'Carica “Rinominato”'));
  await page.keyboard.press('Enter');
  const question = page.getByRole('dialog', { name: /Caricare/ });
  await tabTo(page, question.getByRole('button', { name: 'Carica' }));
  await page.keyboard.press('Enter');
  await expect(saves(page)).toHaveCount(0);
  await expect(reading.article).toBeFocused();
});

test('the colours change at once where motion is not wanted', async ({ page }) => {
  await begin(page);
  const duration = () =>
    page.locator('body').evaluate((body) => getComputedStyle(body).transitionDuration);

  expect(await duration()).toBe('0s');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await duration()).not.toBe('0s');
});

test('the new screens work with no server and no network', async ({ context, page }) => {
  const site = await startSite();
  await page.goto(`${site.address}?seed=5`);
  await keptForOffline(page);
  // A book is on the device from the first time it is opened.
  await page.goto(`${site.address}?seed=5${ABOUT}`);
  await expect(page.getByText(/Questo libro è su questo dispositivo/)).toBeVisible();
  await page.goto(`${site.address}?seed=5`);
  await site.close();
  await context.setOffline(true);

  await page.goto(`${site.address}?seed=5${ABOUT}`);
  await button(page, ui.it.start).click();
  const reading = new Reading(page, 'it', 5);
  await reading.play(some(0, 4));
  await button(page, 'Mappa').click();
  await expect(map(page).getByRole('listitem').first()).toBeAttached();
  await button(page, 'Chiudi').click();
  await save(page, 'Senza rete');
  await button(page, 'Chiudi').click();
  await page.reload();
  await expect(reading.article).toBeVisible();
  await page.goto(`${site.address}?seed=5${ABOUT}`);
  await expect(found(page)).toBeVisible();
  await expect(button(page, 'Salvataggi')).toBeVisible();
});

/** What the first published version of the app had on a device, under seed 5. */
const published = JSON.parse(
  readFileSync(
    new URL('../../../packages/engine/test/fixtures/published-v1.json', import.meta.url),
    'utf8',
  ),
) as { game: string; memory: string };

test('a game of the first published version goes on, and what it found with it', async ({
  context,
  page,
}) => {
  // A file of the same site, so that nothing of the app runs while the old database is made.
  const before = await context.newPage();
  await before.goto('./favicon.svg');
  await before.evaluate(
    ({ game, memory, book }) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('bivio', 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore('game');
          request.result.createObjectStore('memory');
        };
        request.onsuccess = () => {
          const transaction = request.result.transaction(['game', 'memory'], 'readwrite');
          transaction.objectStore('game').put(game, book);
          transaction.objectStore('memory').put(memory, book);
          transaction.oncomplete = () => {
            request.result.close();
            resolve();
          };
        };
        request.onerror = () => reject(request.error);
      }),
    { game: published.game, memory: published.memory, book: story.id },
  );
  await before.close();

  await page.goto(`./?seed=5${ABOUT}`);
  await expect(found(page)).toContainText('La fioritura');
  await button(page, 'Continua a leggere').click();
  await expect(page.getByRole('article')).toContainText('capanno');
  // The ways that version took were not recorded: none is shown as not taken.
  await button(page, 'Mappa').click();
  await expect(map(page).getByRole('listitem').first()).toBeAttached();
  await expect(map(page)).not.toContainText('non pres');
  // The plan of the book came after that game: the room it stands in is uncovered all the same.
  await expect(map(page).getByRole('list', { name: 'Aree scoperte' })).toContainText('Il capanno');
  await button(page, 'Chiudi').click();
  await save(page, 'Dalla versione di prima');
  await expect(saves(page)).toContainText('Il capanno');
});

test('a new version waits while a panel is in use, and the saves are there after it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const site = await startSite();
  await page.goto(`${site.address}?seed=5${ABOUT}`);
  await keptForOffline(page);
  await button(page, ui.it.start).click();
  const reading = new Reading(page, 'it', 5);
  await reading.play(some(0, 4));
  const article = await reading.article.innerText();

  await button(page, 'Salvataggi').click();
  site.publish(process.env.BIVIO_NEXT_BUILD as string);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText(/nuova versione/)).toBeAttached();
  // The panel is over the notice: nothing of it is covered, and nothing reloads by itself.
  await saves(page).getByRole('textbox').fill('Prima di aggiornare');
  await button(page, 'Salva').click();
  await expect(button(page, 'Carica “Prima di aggiornare”')).toBeVisible();
  await button(page, 'Chiudi').click();

  await button(page, 'Mappa').click();
  await expect(map(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await button(page, 'Ricarica').click();

  await expect(page.locator('html')).toHaveAttribute('data-build', 'next');
  await expect(reading.article).toHaveText(article, { useInnerText: true });
  await button(page, 'Salvataggi').click();
  await expect(button(page, 'Carica “Prima di aggiornare”')).toBeVisible();
  await site.close();
});

test('a night spent waiting for day ends in the hoarfrost', async ({ page }) => {
  const reading = await begin(page);

  await reading.play('answer:Ada read go shed stove stove back daybreak wait');

  await page.goto(`./?seed=5${ABOUT}`);
  await expect(found(page)).toContainText('La brina');
});

/**
 * Goes through a panel with the keyboard, forwards then back: the control that has the focus is
 * never, not even in part, under the bar with the title.
 */
async function expectNeverUnderTheHead(page: Page, presses: number): Promise<void> {
  const hidden: string[] = [];
  let reached = 0;
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let press = 0; press < presses; press += 1) {
      await page.keyboard.press(key);
      const under = await page.evaluate(() => {
        const focused = document.activeElement;
        const head = document.querySelector('.drawer-head');
        if (!focused || !head || head.contains(focused) || !focused.closest('.drawer')) {
          return null;
        }
        // The panel itself, which the browser passes through when the keyboard goes round.
        if (focused.matches('.drawer')) {
          return null;
        }
        const above = head.getBoundingClientRect().bottom - focused.getBoundingClientRect().top;
        const name = focused.getAttribute('aria-label') ?? focused.textContent ?? focused.tagName;
        return above > 0.5 ? name : '';
      });
      if (under !== null) {
        reached += 1;
        hidden.push(under);
      }
    }
  }
  expect(reached).toBeGreaterThan(0);
  expect(hidden.filter(Boolean)).toEqual([]);
}

for (const [width, height] of [
  [320, 480],
  [1280, 720],
] as const) {
  test(`nothing reached by keyboard hides under the title of a panel at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const reading = await begin(page);
    await reading.play(some(0, 4));
    await button(page, 'Mappa').click();
    await expectNeverUnderTheHead(page, 12);
    await button(page, 'Chiudi').click();

    await button(page, 'Salvataggi').click();
    for (let number = 1; number <= 8; number += 1) {
      await saves(page).getByRole('textbox').fill(`Salvataggio ${number}`);
      await button(page, 'Salva').click();
      await expect(button(page, `Carica “Salvataggio ${number}”`)).toBeVisible();
    }
    await expectNeverUnderTheHead(page, 32);
  });
}

test('the time of the save has its room before it is known', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const reading = await begin(page);
  const status = page.locator('.save-status');
  await expect(status).toContainText('Salvata');
  const place = () =>
    reading.article.evaluate((node) => node.getBoundingClientRect().top + window.scrollY);
  const filled = await place();

  // As the line is until the first write is over, which a test cannot hold back.
  await status.evaluate((line) => (line.textContent = ''));

  expect(await place()).toBe(filled);
});
