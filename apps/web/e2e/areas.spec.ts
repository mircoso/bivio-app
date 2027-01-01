/** The plan of the glasshouse: it is uncovered room by room, and says nothing of the rest. */
import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import {
  ABOUT,
  expectAccessible,
  expectDrawn,
  keptForOffline,
  Reading,
  story,
  tabTo,
  test,
  ui,
  keepDiscoveries,
  readTheQuestion,
} from './fixtures';
import { startSite } from './site';

const words = JSON.parse(
  readFileSync(
    new URL('../../../stories/glasshouse-night/locales/it.json', import.meta.url),
    'utf8',
  ),
) as Record<string, string>;
const said = (key: string | undefined) => words[key as string] as string;

const AREAS = new Map(story.map?.areas?.map((area) => [area.id, said(area.nameKey)]));
const POINTS = new Map(story.map?.points.map((point) => [point.id, said(point.nameKey)]));

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const map = (page: Page) => page.getByRole('dialog', { name: 'Mappa' });
const listed = (page: Page, name: string) =>
  map(page).getByRole('list', { name }).getByRole('listitem');

async function begin(page: Page, query = `?seed=5${ABOUT}`): Promise<Reading> {
  const reading = new Reading(page, 'it', 5);
  await page.goto(`./${query}`);
  await button(page, ui.it.start).click();
  return reading;
}

/**
 * The map holds these rooms and these places, and no word of any other: not drawn, not in the
 * page, not told to a screen reader.
 */
async function expectUncovered(page: Page, areas: string[], points: string[]) {
  await button(page, 'Mappa').click();
  await expect(listed(page, 'Aree scoperte')).toHaveText(
    areas.map((id) => AREAS.get(id) as string),
  );
  await expect(map(page).locator('.chart-area-name')).toHaveCount(areas.length);
  await expect(map(page).locator('.chart-place')).toHaveCount(points.length);
  await expectDrawn(map(page).getByRole('img'));
  const drawn = await map(page).evaluate((panel) => panel.outerHTML);
  const spoken = await map(page).ariaSnapshot();
  for (const id of points) {
    expect(drawn).toContain(POINTS.get(id));
  }
  const covered = [
    ...[...AREAS].filter(([id]) => !areas.includes(id)),
    ...[...POINTS].filter(([id]) => !points.includes(id)),
  ];
  for (const [, name] of covered) {
    expect(drawn).not.toContain(name);
    expect(spoken).not.toContain(name);
  }
  await page.keyboard.press('Escape');
  await expect(map(page)).toHaveCount(0);
}

/** What the map says and where it draws it. */
async function told(page: Page) {
  await button(page, 'Mappa').click();
  await expectDrawn(map(page).getByRole('img'));
  const lists = await map(page).getByRole('listitem').allTextContents();
  const veil = await map(page)
    .locator('.chart-fog mask')
    // The name of the blur differs from one drawing to the next.
    .evaluate((mask) => mask.innerHTML.replace(/ filter="[^"]*"/g, ''));
  await page.keyboard.press('Escape');
  return { lists, veil };
}

test.use({ locale: 'it-IT', contextOptions: { reducedMotion: 'reduce' } });

const ROOMS = ['entrance', 'office', 'glasshouse', 'shed', 'north', 'boiler'];
const PLACES = ['gate', 'desk', 'basin', 'stove', 'ferns', 'seedlings', 'boiler'];

test('each room is uncovered as it is first entered, and no other', async ({ page }) => {
  test.setTimeout(90_000);
  const reading = await begin(page);
  const uncovered = (rooms: number, places: number) =>
    expectUncovered(page, ROOMS.slice(0, rooms), PLACES.slice(0, places));

  await uncovered(1, 1);
  await reading.play('answer:Ada');
  await uncovered(2, 2);
  await reading.play('go');
  await uncovered(3, 3);
  await reading.play('shed');
  await uncovered(4, 4);
  // The ferns are among the plants of the great glasshouse: a new place, and no new room.
  await reading.play('back ferns');
  await uncovered(4, 5);
  await reading.play('leave seedlings');
  await uncovered(5, 6);
  await reading.play('leave boiler');
  await uncovered(6, 7);
});

test('the same plan is there after a reload', async ({ page }) => {
  const reading = await begin(page);
  await reading.play('answer:Ada go shed back ferns');
  const before = await told(page);

  await reading.expectSaved();
  await page.reload();
  await expect(reading.article).toBeVisible();

  expect(await told(page)).toEqual(before);
});

test('what an earlier game uncovered stays, under a lighter veil', async ({ page }) => {
  const first = await begin(page);
  await first.play('answer:Ada go shed blanket back wrap wait');

  const second = await begin(page);
  await readTheQuestion(page);
  await keepDiscoveries(page).click();
  second.remember({ endings: ['leaves'] });
  await second.play('answer:Ada pot go trapdoor tap');
  await button(page, 'Mappa').click();

  await expect(listed(page, 'Aree scoperte')).toHaveText([
    'L’ingresso',
    'L’ufficio',
    'La grande serra',
    'Sotto la serra',
    'Il capanno · vista in una partita precedente',
  ]);
  await expect(map(page).locator('.chart-outline')).toHaveCount(1);
  await expect(map(page)).toContainText('viste in partite precedenti');
  await expect(map(page).locator('.chart-place[data-here="at"]')).toHaveCount(1);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} colours`, () => {
    test.use({ colorScheme, viewport: { width: 320, height: 640 } });

    test('the plan has no serious accessibility problem, at 200% too', async ({ page }) => {
      const reading = await begin(page);
      await reading.play('answer:Ada go shed back ferns');
      await button(page, 'Mappa').click();
      await expectDrawn(map(page).getByRole('img'));
      await expectAccessible(page, 'the plan');
      await button(page, 'Elenco').click();
      await expectAccessible(page, 'the plan as a list');

      await page.addStyleTag({ content: 'html { font-size: 200% }' });
      await expectAccessible(page, 'the list at 200%');
      await button(page, 'Disegno').click();
      await expectAccessible(page, 'the plan at 200%');
      await expect(button(page, 'Chiudi')).toBeInViewport();
      await button(page, 'Chiudi').click();
      await expect(map(page)).toHaveCount(0);
    });
  });
}

test('the keyboard alone opens the plan, reads its list and leaves it', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const reading = await begin(page);
  await reading.play('answer:Ada go', 'keyboard');

  await tabTo(page, button(page, 'Mappa'));
  await page.keyboard.press('Enter');
  for (const name of ['Centra su di me', 'Ingrandisci', 'Riduci', 'Elenco']) {
    await tabTo(page, button(page, name));
    await page.keyboard.press('Enter');
  }
  await expect(listed(page, 'Aree scoperte')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(button(page, 'Mappa')).toBeFocused();
});

test('a room just uncovered fades in, unless motion is not wanted', async ({ page }) => {
  const reading = await begin(page);
  await reading.play('answer:Ada go');
  await button(page, 'Mappa').click();
  const fresh = map(page).locator('.chart-fresh');
  const animation = () => fresh.evaluate((shape) => getComputedStyle(shape).animationName);

  await expect(fresh).toHaveCount(1);
  expect(await animation()).toBe('none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await animation()).toBe('chart-uncover');
});

test('the plan is drawn with no server and no network', async ({ context, page }) => {
  const site = await startSite();
  await page.goto(`${site.address}?seed=5`);
  await keptForOffline(page);
  // A book is on the device from the first time it is opened.
  await page.goto(`${site.address}?seed=5${ABOUT}`);
  await expect(page.getByText(/Questo libro è su questo dispositivo/)).toBeVisible();
  await site.close();
  await context.setOffline(true);
  await page.reload();

  await button(page, ui.it.start).click();
  const reading = new Reading(page, 'it', 5);
  await reading.play('answer:Ada go');

  await expectUncovered(page, ROOMS.slice(0, 3), PLACES.slice(0, 3));
});

/** The least width the plan is drawn at, on screens of these sizes, as it opens. */
for (const [width, height, least] of [
  [320, 640, 270],
  [360, 740, 310],
  [1280, 800, 440],
  [1920, 1080, 500],
] as const) {
  test(`the whole plan is in sight as it opens at ${width}px, as large as there is room for`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const reading = await begin(page);
    await reading.play('answer:Ada go');
    await button(page, 'Mappa').click();
    await expectDrawn(map(page).getByRole('img'));
    const box = map(page).getByRole('group', { name: 'Disegno della mappa' });
    const overflow = () =>
      box.evaluate((element) => [
        element.scrollWidth - element.clientWidth,
        element.scrollHeight - element.clientHeight,
      ]);

    expect(await overflow()).toEqual([0, 0]);
    const drawn = await map(page).locator('.chart-canvas').boundingBox();
    expect(drawn?.width).toBeGreaterThanOrEqual(least);
    expect((drawn?.y ?? 0) + (drawn?.height ?? 0)).toBeLessThanOrEqual(height);
    // Nothing but the buttons stands between the title and the drawing: the words come after it.
    const tools = await map(page).locator('.map-tools').boundingBox();
    expect((drawn?.y ?? 0) - ((tools?.y ?? 0) + (tools?.height ?? 0))).toBeLessThanOrEqual(24);
    // Opening it does not scroll the panel.
    expect(await map(page).evaluate((panel) => panel.scrollTop)).toBe(0);
    // It is enlarged on request all the same.
    await button(page, 'Ingrandisci').click();
    expect((await overflow())[1]).toBeGreaterThan(0);
    await button(page, 'Riduci').click();
    expect(await overflow()).toEqual([0, 0]);
  });
}

const shownNames = (page: Page) =>
  map(page).locator('.chart-name:visible, .chart-area-name:visible').allTextContents();

test('on a narrow screen the names are those of where the reader is and next to it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const reading = await begin(page);
  await reading.play('answer:Ada go shed back ferns leave seedlings leave boiler back');
  await button(page, 'Mappa').click();
  await expectDrawn(map(page).getByRole('img'));

  // In the great glasshouse: its plant, and the places a way joins it to.
  const near = ['desk', 'basin', 'stove', 'ferns', 'seedlings', 'boiler'].map(
    (id) => POINTS.get(id) as string,
  );
  const shown = await shownNames(page);
  expect(shown).toContain(POINTS.get('basin'));
  expect(shown.filter((name) => !near.includes(name))).toEqual([]);
  // The ways are thinner there.
  const way = map(page).locator('[data-walked="now"]').first();
  await expect(way).toHaveCSS('stroke-width', '3px');

  // Enlarged, there is room for the others.
  await button(page, 'Ingrandisci').click();
  await button(page, 'Ingrandisci').click();
  await expect.poll(() => shownNames(page)).toContain(POINTS.get('gate'));
});

test('the names stay where they are in a script written from right to left', async ({ page }) => {
  const reading = await begin(page);
  await reading.play('answer:Ada go shed');
  await button(page, 'Mappa').click();
  await expectDrawn(map(page).getByRole('img'));
  const places = () =>
    map(page)
      .locator('.chart-name, .chart-area-name')
      .evaluateAll((all) =>
        all.map((label) => {
          const { x, y } = label.getBoundingClientRect();
          return [Math.round(x), Math.round(y)];
        }),
      );
  const before = await places();

  // No book here is written that way: its words are told to be.
  await map(page)
    .locator('.chart-canvas [dir]')
    .evaluateAll((all) => all.forEach((one) => one.setAttribute('dir', 'rtl')));

  expect(await places()).toEqual(before);
});

/**
 * The contrast of a way with what is beside it, along a straight stretch going up, from the pixels
 * on the screen: the line with its halo, and the line with the ground beyond the halo.
 */
async function contrastAlong(page: Page, x: number, from: number, to: number) {
  const canvas = await map(page).locator('.chart-canvas').boundingBox();
  if (!canvas) {
    throw new Error('The plan is not drawn');
  }
  const scale = canvas.width / 900;
  const shot = await page.screenshot();
  return page.evaluate(
    async ({ picture, centre, top, bottom }) => {
      const bytes = Uint8Array.from(atob(picture), (one) => one.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const drawing = new OffscreenCanvas(image.width, image.height).getContext('2d');
      if (!drawing) {
        throw new Error('No canvas');
      }
      drawing.drawImage(image, 0, 0);
      const light = (px: number, py: number) => {
        const [r, g, b] = [...drawing.getImageData(px, py, 1, 1).data].map((value) => {
          const part = value / 255;
          return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
        }) as [number, number, number];
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      const halo: number[] = [];
      const ground: number[] = [];
      for (let py = Math.ceil(top); py < bottom; py += 1) {
        const line = light(Math.round(centre), py);
        const beside = (away: number) => light(Math.round(centre + away), py);
        halo.push(Math.min(ratio(line, beside(-3)), ratio(line, beside(3))));
        ground.push(Math.max(ratio(line, beside(-9)), ratio(line, beside(9))));
      }
      // A dashed line is there for a little more than half of its length: what is drawn is the
      // upper part of the measures.
      const drawn = (all: number[]) => all.sort((a, b) => b - a)[Math.floor(all.length * 0.4)];
      return { halo: drawn(halo) as number, ground: drawn(ground) as number };
    },
    {
      picture: shot.toString('base64'),
      centre: canvas.x + x * scale,
      top: canvas.y + from * scale,
      bottom: canvas.y + to * scale,
    },
  );
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`a way through a room seen in an earlier game is read, in ${colorScheme} colours`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    const first = await begin(page);
    await first.play('answer:Ada go shed');
    await button(page, ui.it.restart).click();
    await readTheQuestion(page);
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Ricomincia e tieni le scoperte' })
      .click();
    await button(page, 'Mappa').click();
    await expectDrawn(map(page).getByRole('img'));
    await expect(map(page).locator('.chart-outline')).toHaveCount(3);

    // The way to the stove, where it goes up through the great glasshouse.
    const contrast = await contrastAlong(page, 430, 385, 455);

    // What graphics that carry meaning need: 3 to 1.
    expect(contrast.halo).toBeGreaterThanOrEqual(3);
    expect(contrast.ground).toBeGreaterThanOrEqual(3);
  });
}
