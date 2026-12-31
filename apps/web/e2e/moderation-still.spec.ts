/**
 * The moderation page while the server answers. A press is aimed at what is there before the answer
 * and may come after it: no answer moves an entry or a button, whatever it says and however wide the
 * page is. The server is a stand-in, which answers when it is told and as it is told.
 */
import { expect, test, type Page, type Route } from '@playwright/test';
import type { ManagedBook } from '../src/books/shared';
import type { Judged } from '../src/opinions/moderation';
import { settled } from './moderation-page';

test.use({ locale: 'it-IT' });

const one = (id: number, name: string, more: Partial<Judged> = {}): Judged => ({
  id,
  book: 'glasshouse-night',
  kind: 'post',
  language: 'it',
  sent: '2026-12-30T08:15:00.000Z',
  name,
  text: 'Bella storia',
  spoiler: false,
  likeAuthor: false,
  ...more,
});
const PENDING = [
  one(1, 'Uno'),
  one(2, 'Due', { spoiler: true }),
  one(3, 'Tre', { kind: 'reply', parent: { name: 'Sei', text: 'Chi lo sa?', shown: true } }),
  one(4, 'Quattro', { kind: 'reply', parent: { name: '', text: '', shown: false } }),
  one(5, 'Cinque', { kind: 'review', stars: 4 }),
];
const PUBLISHED = [
  one(6, 'Sei'),
  one(7, 'Sette', { spoiler: true }),
  one(8, 'Otto', { kind: 'reply', parent: { name: 'Sei', text: 'Chi lo sa?', shown: true } }),
];

const book = (id: string, title: string, more: Partial<ManagedBook> = {}): ManagedBook => ({
  id,
  state: 'waiting',
  card: {
    id,
    baseLanguage: 'it',
    languages: ['it'],
    titleKey: 'title',
    texts: { it: { title } },
    file: `new-books/${id}/B00k.json`,
  },
  ...more,
});
const BOOKS = [
  book('nove', 'Il nono libro, che ha un titolo più lungo degli altri', { draft: { ready: true } }),
  book('dieci', 'Dieci', { draft: { ready: false } }),
  book('undici', 'Undici', { state: 'public', draft: { ready: true } }),
  book('dodici', 'Dodici', { state: 'public' }),
];
const TITLE = BOOKS[0]?.card.texts.it?.title as string;
const ENTRIES = PENDING.length + PUBLISHED.length + BOOKS.length;

/** The actions, and what each of them changes when it is done. */
const ACTIONS: [button: string, name: string, changed: (number | string)[]][] = [
  ['Approva', 'Uno', [1]],
  ['Segna come spoiler', 'Uno', [1]],
  ['Non è uno spoiler', 'Due', [2]],
  ['Rifiuta', 'Uno', [1]],
  ['Rifiuta', 'Quattro', [4]],
  ['Segna come spoiler', 'Sei', [6]],
  ['Non è uno spoiler', 'Sette', [7]],
  // A message takes its replies with it, in both lists.
  ['Togli dal sito', 'Sei', [6, 3, 8]],
  ['Pubblica', TITLE, ['nove']],
  ['Ritira', 'Undici', ['undici']],
  ['Ritira', 'Dodici', ['dodici']],
];
/** Those that ask first. */
const ERASING = ['Rifiuta', 'Togli dal sito', 'Pubblica', 'Ritira'];

type Answer = (route: Route, changed: (number | string)[]) => Promise<void>;
const error = (status: number, why: string): Answer => {
  return (route) => route.fulfill({ status, json: { error: why } });
};
const done: Answer = (route, changed) => route.fulfill({ json: { changed } });
const noServer: Answer = (route) => route.fulfill({ status: 500, body: 'no' });
const ANSWERS: [string, Answer][] = [
  ['done', done],
  ['already dealt with', error(409, 'unchanged')],
  ['a failure of the server', noServer],
  ['too many requests', error(429, 'limited')],
  ['no network', (route) => route.abort('internetdisconnected')],
];

const entries = (page: Page) => page.locator('.opinions > li');
const entry = (page: Page, name: string) =>
  entries(page).filter({ has: page.locator('.who').getByText(name, { exact: true }) });
const button = (page: Page, action: string, name: string) =>
  page.getByRole('button', { name: `${action}: ${name}`, exact: true });

/** Opens the page with the stand-in; what is asked waits until the test answers it. */
async function opened(page: Page) {
  const asked: string[] = [];
  const waiting: Route[] = [];
  await page.route('**/api/moderation/**', async (route) => {
    const path = new URL(route.request().url()).pathname.split('/moderation/')[1] as string;
    if (route.request().method() === 'GET') {
      await route.fulfill({
        json: {
          items: path === 'books' ? BOOKS : path === 'pending' ? PENDING : PUBLISHED,
          more: false,
        },
      });
      return;
    }
    const { action = 'out' } = (route.request().postDataJSON() ?? {}) as { action?: string };
    asked.push(`${action} ${path}`);
    waiting.push(route);
  });
  await page.goto('./moderazione');
  await expect(entries(page)).toHaveCount(ENTRIES);
  await settled(page);
  return {
    asked,
    answer: async (how: Answer, changed: (number | string)[] = []) => {
      await expect.poll(() => waiting.length).toBe(1);
      await how(waiting.pop() as Route, changed);
    },
  };
}

/** Where every entry is, and every button that can be pressed, from the start of the page. */
const places = (page: Page) =>
  page.evaluate(() => {
    const place = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [x + scrollX, y + scrollY, width, height].map((side) => Math.round(side * 10) / 10);
    };
    return Array.from(document.querySelectorAll('.opinions > li'), (li) => ({
      name: li.querySelector('.who bdi')?.textContent,
      entry: place(li),
      buttons: Array.from(li.querySelectorAll('button'))
        .filter((found) => found.checkVisibility({ visibilityProperty: true }))
        .map(place),
    }));
  });
type Places = Awaited<ReturnType<typeof places>>;
/** Without the buttons of those that have none left. */
const but = (all: Places, names: string[]) =>
  all.map((found) => (names.includes(found.name ?? '') ? { ...found, buttons: [] } : found));
const nameOf = (id: number | string) =>
  [...PENDING, ...PUBLISHED].find((had) => had.id === id)?.name ??
  BOOKS.find((had) => had.id === id)?.card.texts.it?.title ??
  '';

for (const width of [320, 360, 390, 768]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 740 } });

    for (const [how, answer] of ANSWERS) {
      test(`no answer moves an entry: ${how}`, async ({ page }) => {
        const { answer: give } = await opened(page);

        for (const [action, name, changed] of ACTIONS) {
          await test.step(`${action}: ${name}`, async () => {
            const start = await places(page);
            await button(page, action, name).click();
            const erasing = ERASING.includes(action);
            if (erasing) {
              await page.getByRole('group').getByRole('button', { name: action }).click();
            }
            const before = await places(page);
            if (!erasing) {
              expect(before).toEqual(start);
            }

            await give(answer, changed);

            const over =
              how === 'already dealt with' || (how === 'done' && (erasing || action === 'Approva'));
            const told = how === 'done' ? changed.map(nameOf) : [name];
            for (const each of told) {
              await expect(
                entry(page, each).getByRole(how === 'done' ? 'status' : 'alert'),
              ).toHaveText(/\S/);
            }
            const gone = over ? told : [];
            expect(but(await places(page), gone)).toEqual(but(before, gone));
            for (const each of gone) {
              await expect(entry(page, each).getByRole('button')).toHaveCount(0);
            }

            if (!over) {
              // Pressed again, after a failure or to take the mark back.
              const again = erasing
                ? page.getByRole('group').getByRole('button', { name: action })
                : entry(page, name).getByRole('button', {
                    name: how === 'done' ? /spoiler/ : action,
                  });
              await again.click();
              await give(noServer);
              await expect(entry(page, name).getByRole('alert')).toHaveText(/\S/);
              expect(await places(page)).toEqual(before);
            }
          });
          await page.getByRole('button', { name: 'Aggiorna' }).click();
          await expect(entries(page).getByRole('alert')).toHaveCount(0);
          await expect(entries(page)).toHaveCount(ENTRIES);
        }
      });
    }

    test('where one entry was refused from, another is never published', async ({ page }) => {
      const { asked, answer: give } = await opened(page);
      await button(page, 'Rifiuta', 'Due').scrollIntoViewIfNeeded();
      const box = await button(page, 'Rifiuta', 'Due').boundingBox();
      if (box === null) {
        throw new Error('Nothing to press');
      }
      await button(page, 'Segna come spoiler', 'Uno').click();
      await give(done, [1]);
      await expect(button(page, 'Non è uno spoiler', 'Uno')).toBeVisible();

      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);

      await expect(entry(page, 'Due').getByRole('group')).toBeVisible();
      expect(asked).toEqual(['spoiler items/1']);
    });

    test('with no session, or no way to end it, there is no entry left to press', async ({
      page,
    }) => {
      const { answer: give } = await opened(page);
      await button(page, 'Approva', 'Uno').click();
      await give(error(404, 'unknown'));
      await expect(page.getByLabel('Chiave')).toBeVisible();
      await expect(entries(page)).toHaveCount(0);

      await page.reload();
      await expect(entries(page)).toHaveCount(ENTRIES);
      await page.getByRole('button', { name: 'Esci' }).click();
      await give(noServer);
      await expect(page.getByRole('alert')).toBeVisible();
      await expect(entries(page)).toHaveCount(0);
      await page.getByRole('button', { name: 'Aggiorna' }).click();
      await expect(entries(page)).toHaveCount(ENTRIES);
    });
  });
}

test('a question at the bottom of the window moves the page by what it needs alone', async ({
  page,
}) => {
  await opened(page);
  const eraser = button(page, 'Rifiuta', 'Tre');
  // The button is the last thing that is seen.
  await eraser.evaluate((found) => {
    window.scrollBy(0, found.getBoundingClientRect().bottom - window.innerHeight + 4);
  });
  const from = await page.evaluate(() => window.scrollY);

  await eraser.click();

  const question = page.getByRole('group');
  await expect(question.getByRole('button', { name: 'Annulla' })).toBeFocused();
  const { bottom, top, height, moved } = await question.evaluate(
    (found, before) => ({
      bottom: found.getBoundingClientRect().bottom,
      top: found.getBoundingClientRect().top,
      height: window.innerHeight,
      moved: window.scrollY - before,
    }),
    from,
  );
  expect(moved).toBeGreaterThan(0);
  expect(top).toBeGreaterThanOrEqual(0);
  // All of it is seen, and nothing more has come in under it.
  expect(Math.abs(height - bottom)).toBeLessThanOrEqual(1);
});

test('a question that is all in the window does not move the page', async ({ page }) => {
  await opened(page);
  const from = await page.evaluate(() => window.scrollY);

  await button(page, 'Rifiuta', 'Uno').click();

  await expect(page.getByRole('group').getByRole('button', { name: 'Annulla' })).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(from);
});

test('a press on an entry that has just moved is not heard, whatever has moved it', async ({
  page,
}) => {
  const { asked } = await opened(page);

  await page.evaluate(async () => {
    const main = document.querySelector('main') as HTMLElement;
    const pressed = document.querySelectorAll('.opinions > li')[1]?.querySelector('button');
    const added = document.createElement('p');
    added.textContent = 'Something nobody foresaw';
    main.prepend(added);
    // Until the page has been laid out again, and who watches it has been told.
    await new Promise<void>((resolve) => {
      new ResizeObserver(() => resolve()).observe(added);
    });
    pressed?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
  });
  expect(asked).toEqual([]);

  // The entry that was there is pressed in the end: only the first moments do not count.
  await expect(async () => {
    await button(page, 'Approva', 'Due').click();
    expect(asked).toEqual(['approve items/2']);
  }).toPass();
});
