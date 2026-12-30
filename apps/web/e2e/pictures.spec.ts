import { expect, type Locator, type Page } from '@playwright/test';
import { ABOUT, expectDrawn, Reading, test, ui } from './fixtures';

/** Where something is on the page, however far it has been scrolled. */
const place = (element: Locator) =>
  element.evaluate((node) => Math.round(node.getBoundingClientRect().top + window.scrollY));

/** Keeps the pictures from arriving until they are let through. */
async function holdPictures(page: Page) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/assets/{covers,img}/*', async (route) => {
    await released;
    await route.continue();
  });
  return () => release();
}

test.describe('pictures on a phone', () => {
  // Without the worker, which would hand them out before the test could hold them back.
  test.use({ locale: 'it-IT', viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });

  test('have their room before they arrive: nothing moves when they do', async ({ page }) => {
    const release = await holdPictures(page);
    await page.goto(`./?seed=5${ABOUT}`, { waitUntil: 'domcontentloaded' });
    const start = page.getByRole('button', { name: ui.it.start });
    const cover = page.locator('img.cover');
    const before = await place(start);
    expect(await cover.evaluate((image: HTMLImageElement) => image.complete)).toBe(false);

    release();
    await expectDrawn(cover);
    expect(await place(start)).toBe(before);

    const releaseScene = await holdPictures(page);
    await start.click();
    // The first page of the story has a picture.
    const reading = new Reading(page, 'it', 5);
    const scene = page.locator('img.scene');
    const top = await place(reading.article);

    releaseScene();
    await expectDrawn(scene);
    expect(await place(reading.article)).toBe(top);
  });
});
