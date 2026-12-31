/** The order of the books in the library, chosen by the reader, and its pages. */
import { expect, type Page } from '@playwright/test';
import { expectAccessible, keptForOffline, test } from './fixtures';
import { startSite, type Site } from './site';

/** Twelve to a page. */
const PAGE = 12;
/** The books of the builds made for these tests (see `global-setup.ts`): all of them invented. */
const FEW = 4;

const entries = (page: Page) => page.locator('.books > li:not(.ad-slot)');
const titles = (page: Page) => entries(page).getByRole('heading', { level: 2 }).allTextContents();
const sort = (page: Page) => page.getByRole('combobox', { name: 'Ordina per' });
const pager = (page: Page) => page.getByRole('navigation', { name: 'Pagine' });
const next = (page: Page) => page.getByRole('link', { name: 'Pagina successiva' });
const list = (page: Page) => page.getByRole('list', { name: 'Libri' });

/**
 * The list has the focus, and its top is where the reader looks: at the top of the screen, or as
 * near to it as a short last page lets the document be scrolled.
 */
async function expectAtTop(page: Page) {
  await expect(list(page)).toBeFocused();
  await expect
    .poll(() =>
      list(page).evaluate((element) => {
        const { top } = element.getBoundingClientRect();
        const { scrollHeight, clientHeight, scrollTop } = document.documentElement;
        return top >= 0 && (top < 40 || scrollTop >= scrollHeight - clientHeight - 1);
      }),
    )
    .toBe(true);
}

test.use({ locale: 'it-IT' });

/** Serves a build of its own to each test. */
function serving(build: 'BIVIO_FEW_BUILD' | 'BIVIO_CROWDED_BUILD'): () => Site {
  let site: Site;
  test.beforeEach(async () => {
    site = await startSite('/bivio/', process.env[build] as string);
  });
  // The page goes first: what it is still asking for would be refused, and said in the console.
  test.afterEach(async ({ page }) => {
    await page.close();
    await site.close();
  });
  return () => site;
}

test.describe('a library of few books', () => {
  const site = serving('BIVIO_FEW_BUILD');

  test('has no pager, and offers the orders', async ({ page }) => {
    await page.goto(site().address);

    await expect(sort(page)).toHaveValue('recommended');
    await expect(entries(page)).toHaveCount(FEW);
    await expect(pager(page)).toHaveCount(0);
  });
});

test.describe('a library of many books', () => {
  const site = serving('BIVIO_CROWDED_BUILD');

  test('keeps the order chosen across a reload', async ({ page }) => {
    await page.goto(site().address);
    const recommended = await titles(page);
    expect(recommended).toHaveLength(PAGE);

    await sort(page).selectOption('title');
    const byTitle = await titles(page);
    expect(byTitle).not.toEqual(recommended);
    await page.reload();

    await expect(sort(page)).toHaveValue('title');
    expect(await titles(page)).toEqual(byTitle);
  });

  test('is turned page by page, with the history and across a reload', async ({ page }) => {
    await page.goto(site().address);
    await expect(pager(page)).toContainText('Pagina 1 di 3');
    const first = await titles(page);

    await next(page).click();
    await expect(page).toHaveURL(/#\/\?page=2$/);
    await expect(pager(page).getByRole('status')).toHaveText('Pagina 2 di 3');
    await expectAtTop(page);
    const second = await titles(page);
    expect(second).toHaveLength(PAGE);
    expect(second.filter((title) => first.includes(title))).toEqual([]);

    await page.reload();
    await expect(pager(page)).toContainText('Pagina 2 di 3');
    expect(await titles(page)).toEqual(second);

    await next(page).scrollIntoViewIfNeeded();
    await next(page).focus();
    await page.keyboard.press('Enter');
    await expect(pager(page)).toContainText('Pagina 3 di 3');
    await expect(next(page)).toHaveCount(0);
    await expectAtTop(page);

    await page.goBack();
    await expect(pager(page)).toContainText('Pagina 2 di 3');
    await expectAtTop(page);
    await page.goBack();
    await expect(pager(page)).toContainText('Pagina 1 di 3');
    await expectAtTop(page);
    expect(await titles(page)).toEqual(first);
    await page.goForward();
    await expect(pager(page)).toContainText('Pagina 2 di 3');
    await expectAtTop(page);
  });

  test('brings an address past the end back to the last page', async ({ page }) => {
    await page.goto(`${site().address}#/?page=40`);

    await expect(pager(page)).toContainText('Pagina 3 di 3');
    await expect(page).toHaveURL(/#\/\?page=3$/);
  });

  test('works offline, page after page', async ({ context, page }) => {
    await page.goto(site().address);
    await keptForOffline(page);
    site().down(true);
    await context.setOffline(true);

    await next(page).click();

    await expect(pager(page)).toContainText('Pagina 2 di 3');
    expect(await titles(page)).toHaveLength(PAGE);
  });

  for (const colorScheme of ['light', 'dark'] as const) {
    test(`fits a narrow screen with large text, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width: 320, height: 700 });
      await page.goto(`${site().address}#/?page=2`);
      await expect(pager(page)).toBeVisible();
      await expectAccessible(page, `page 2, ${colorScheme}`);

      await page.addStyleTag({ content: 'html { font-size: 200% }' });
      await expectAccessible(page, `page 2, large text, ${colorScheme}`);
      await next(page).click();
      await expectAtTop(page);
    });
  }
});
