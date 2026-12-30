/** A newer build published at the same address while the app is in use. */
import { expect, type Page } from '@playwright/test';
import {
  ABOUT,
  bookEntry,
  expectAccessible,
  keptForOffline,
  READ,
  Reading,
  test,
  TO_THE_BLOOM,
  ui,
} from './fixtures';
import { startSite, type Site } from './site';

const NEXT = () => process.env.BIVIO_NEXT_BUILD as string;
const moves = TO_THE_BLOOM.split(' ');
const some = (from: number, to?: number) => moves.slice(from, to).join(' ');

/** What the device has on record: the games and what was found. */
const saved = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<unknown[]>((resolve) => {
        const request = indexedDB.open('bivio');
        request.onsuccess = () => {
          const database = request.result;
          const transaction = database.transaction(['game', 'memory'], 'readonly');
          const all = ['game', 'memory'].map((name) => transaction.objectStore(name).getAll());
          transaction.oncomplete = () => {
            database.close();
            resolve(all.map(({ result }) => result));
          };
        };
      }),
  );

/** What the app does when the reader comes back to it. */
const lookForUpdate = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

const shown = async (page: Page) => [
  await page.getByRole('article').innerText(),
  await page.getByRole('complementary', { name: ui.it.sheet }).innerText(),
];

const build = (page: Page) => page.locator('html');

/**
 * Goes through the page with the keyboard, forwards then back: the control that has the focus is
 * never, not even in part, under the notice at the foot of the screen.
 */
async function expectNeverCovered(page: Page, where: string): Promise<void> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
  });
  const reached: string[] = [];
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let press = 0; press < 14; press += 1) {
      await page.keyboard.press(key);
      const covered = await page.evaluate(() => {
        const focused = document.activeElement;
        const panel = document.querySelector('.update');
        if (!focused || focused === document.body || !panel || panel.contains(focused)) {
          return null;
        }
        const below = focused.getBoundingClientRect().bottom - panel.getBoundingClientRect().top;
        return below > 0.5 ? `${focused.tagName} ${focused.textContent}` : '';
      });
      if (covered !== null) {
        reached.push(covered);
      }
    }
  }
  expect(reached.length, `controls reached: ${where}`).toBeGreaterThan(0);
  expect(reached.filter(Boolean), `covered by the notice: ${where}`).toEqual([]);
}

test.describe('a new version', () => {
  test.use({ locale: 'it-IT' });
  let site: Site;

  test.beforeEach(async () => {
    site = await startSite();
  });
  test.afterEach(() => site.close());

  // The browser also looks on its own now and then, so what the app does is counted.
  test('is looked for when the reader comes back to the app, and every hour', async ({ page }) => {
    await page.clock.install();
    await page.addInitScript(() => {
      const update = ServiceWorkerRegistration.prototype.update;
      ServiceWorkerRegistration.prototype.update = function (this: ServiceWorkerRegistration) {
        document.documentElement.dataset.looked = String(
          Number(document.documentElement.dataset.looked ?? 0) + 1,
        );
        return update.call(this);
      };
    });
    await page.goto(site.address);
    await keptForOffline(page);
    const looked = () => page.locator('html').getAttribute('data-looked');
    expect(await looked()).toBeNull();

    await lookForUpdate(page);
    await expect.poll(looked).toBe('1');

    await page.clock.fastForward('01:00:01');
    await expect.poll(looked).toBe('2');
  });

  test('is proposed to every open window and takes nothing from the game', async ({
    context,
    page,
  }) => {
    const reading = new Reading(page, 'it', 5);
    await page.goto(`${site.address}?seed=5${ABOUT}`);
    await keptForOffline(page);
    await page.getByRole('button', { name: ui.it.start }).click();
    await reading.play(some(0, 7));
    const other = await context.newPage();
    await other.goto(site.address);
    await expect(other.getByRole('listitem').first()).toBeVisible();

    site.publish(NEXT());
    await lookForUpdate(page);

    await expect(page.getByText(/nuova versione/)).toBeVisible();
    await expect(other.getByText(/nuova versione/)).toBeVisible();
    await page.setViewportSize({ width: 320, height: 700 });
    await expectAccessible(page, 'a new version is proposed');
    await page.setViewportSize({ width: 1280, height: 800 });
    // Nothing has changed under the reader's hands, and the game goes on.
    await expect(build(page)).not.toHaveAttribute('data-build');
    await reading.play(some(7, 9));
    const before = [await saved(page), await shown(page)];

    await page.getByRole('button', { name: 'Ricarica' }).click();

    await expect(build(page)).toHaveAttribute('data-build', 'next');
    await reading.expectPage();
    expect([await saved(page), await shown(page)]).toEqual(before);
    await expect(page.getByText(/nuova versione/)).toHaveCount(0);

    // The other window is older than what now runs.
    await expect(other.getByRole('alert')).toContainText('bivio è stato aggiornato');
    await expect(other.getByRole('list')).toHaveCount(0);
    await expectAccessible(other, 'the page is out of date');
    await other.getByRole('button', { name: 'Ricarica' }).click();
    await expect(build(other)).toHaveAttribute('data-build', 'next');
    await expect(other.getByRole('listitem').first()).toBeVisible();

    // The dice go on falling as they would have, to the same ending.
    await reading.play(some(9));
    await expect(page.getByText(reading.ending, { exact: false }).last()).toBeVisible();
  });

  for (const at of ['top', 'end'] as const) {
    test(`is announced without moving what is under the reader's finger, at the ${at} of the page`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 360, height: 700 });
      const reading = new Reading(page, 'it', 5);
      await page.goto(`${site.address}?seed=5${ABOUT}`);
      await keptForOffline(page);
      await page.getByRole('button', { name: ui.it.start }).click();
      await reading.play('answer:Ada read');
      if (at === 'end') {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      }
      // Every control of the page, where it is on the screen.
      const places = () =>
        page
          .locator('.screen button, .screen a, .screen select')
          .evaluateAll((all) => all.map((node) => Math.round(node.getBoundingClientRect().top)));
      await page.evaluate(() => document.fonts.ready);
      const before = await places();

      site.publish(NEXT());
      await lookForUpdate(page);

      const notice = page.getByText(/nuova versione/);
      await expect(notice).toBeVisible();
      await expect(notice).toBeInViewport();
      expect(await places()).toEqual(before);
      // Nothing stays covered: the last way of the page can still be brought above the notice.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const last = await page.locator('button.way').last().boundingBox();
      const panel = await page.locator('.update').boundingBox();
      expect((last?.y ?? 0) + (last?.height ?? 0)).toBeLessThanOrEqual(panel?.y ?? 0);
    });
  }

  for (const width of [320, 360]) {
    test(`leaves no control hidden under it for the keyboard, at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 640 });
      await page.goto(`${site.address}?seed=5`);
      await keptForOffline(page);
      // With the invitation to install too: the library has both.
      await page.evaluate(() =>
        window.dispatchEvent(
          Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
            prompt: async () => {},
          }),
        ),
      );
      await expect(page.getByRole('button', { name: 'Installa' })).toBeVisible();
      site.publish(NEXT());
      await lookForUpdate(page);
      const notice = page.getByText(/nuova versione/);
      await expect(notice).toBeVisible();

      await expectNeverCovered(page, 'library');
      await bookEntry(page, 'it').getByRole('link').click();
      await expect(page.getByRole('button', { name: ui.it.start })).toBeVisible();
      await expectNeverCovered(page, 'page of the book');
      await page.getByRole('button', { name: ui.it.start }).click();
      const reading = new Reading(page, 'it', 5);
      await reading.play('answer:Ada');
      await expectNeverCovered(page, 'reading');
    });
  }

  test('reaches the installed app, offline, from a browser tab, with the newer game', async ({
    context,
    page: tab,
  }) => {
    const installed = await context.newPage();
    const window = await context.newCDPSession(installed);
    await window.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'display-mode', value: 'standalone' }],
    });
    const inApp = new Reading(installed, 'it', 5);
    await installed.goto(`${site.address}?seed=5${ABOUT}`);
    await keptForOffline(installed);
    await installed.getByRole('button', { name: ui.it.start }).click();
    await inApp.play(some(0, 4));
    await window.send('Network.enable');
    await window.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });

    const inTab = new Reading(tab, 'it', 5);
    inTab.follow(some(0, 4));
    await tab.goto(`${site.address}${READ}`);
    await inTab.play(some(4, 6));
    site.publish(NEXT());
    await lookForUpdate(tab);
    await tab.getByRole('button', { name: 'Ricarica' }).click();
    await expect(build(tab)).toHaveAttribute('data-build', 'next');
    await inTab.play(some(6, 8));

    await expect(installed.getByRole('alert')).toContainText('bivio è stato aggiornato');
    await installed.getByRole('button', { name: 'Ricarica' }).click();

    await expect(build(installed)).toHaveAttribute('data-build', 'next');
    inApp.follow(some(4, 8));
    await inApp.expectPage();
    await inApp.play(some(8));
    await expect(installed.getByText(inApp.ending, { exact: false }).last()).toBeVisible();
  });

  test('also stops a window reloaded by force, which no worker looks after', async ({
    context,
    page,
  }) => {
    const reading = new Reading(page, 'it', 5);
    await page.goto(`${site.address}?seed=5${ABOUT}`);
    await keptForOffline(page);
    await page.getByRole('button', { name: ui.it.start }).click();
    await reading.play(some(0, 4));

    const forced = await context.newPage();
    await forced.goto(`${site.address}${READ}`);
    await keptForOffline(forced);
    // What Ctrl+F5 does.
    const browser = await context.newCDPSession(forced);
    await browser.send('Page.reload', { ignoreCache: true });
    await expect(forced.getByRole('article')).toBeVisible();
    await expect
      .poll(() => forced.evaluate(() => navigator.serviceWorker.controller === null))
      .toBe(true);

    site.publish(NEXT());
    await lookForUpdate(page);
    await page.getByRole('button', { name: 'Ricarica' }).click();
    await expect(build(page)).toHaveAttribute('data-build', 'next');

    await expect(forced.getByRole('alert')).toContainText('bivio è stato aggiornato');
    await expect(forced.getByRole('article')).toHaveCount(0);
    await forced.getByRole('button', { name: 'Ricarica' }).click();
    await expect(build(forced)).toHaveAttribute('data-build', 'next');
    await expect(forced.getByRole('article')).toBeVisible();
  });

  test('that changes the database stops the older page, also when reloaded', async ({
    context,
    page,
  }) => {
    await page.goto(`${site.address}?seed=5${ABOUT}`);
    await page.getByRole('button', { name: ui.it.start }).click();
    await expect(page.getByRole('article')).toBeVisible();

    const newer = await context.newPage();
    // Any file of the same site will do: what matters is who else has the database open.
    await newer.goto(`${site.address}favicon.svg`);
    await newer.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const request = indexedDB.open('bivio', 3);
          request.onsuccess = () => {
            request.result.close();
            resolve();
          };
        }),
    );

    await expect(page.getByRole('alert')).toContainText('bivio è stato aggiornato');
    await expect(page.getByRole('article')).toHaveCount(0);

    // Not reloaded yet into a newer app: it must not offer to start over.
    const again = await context.newPage();
    await again.goto(`${site.address}${ABOUT}`);
    await expect(again.getByRole('alert')).toContainText('collegati a internet');
    await expect(again.getByRole('button', { name: ui.it.start })).toHaveCount(0);
  });
});
