/**
 * What the tests expect to read is taken from the book itself: the engine plays the same moves as
 * the reader does, with the same seed, and says which page and which labels come next.
 */
import { readFileSync } from 'node:fs';
import {
  createEngine,
  emptyMemory,
  fillPlaceholders,
  parseLocale,
  parseStory,
  serializeSave,
  type Action,
  type GameMemory,
  type GameState,
} from '@bivio/engine';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test as base, type Locator, type Page } from '@playwright/test';

const folder = new URL('../../../stories/glasshouse-night/', import.meta.url);
const read = (path: string): unknown => JSON.parse(readFileSync(new URL(path, folder), 'utf8'));

export const story = parseStory(read('story.json'));
const engine = createEngine(story);

export type Language = 'it' | 'en';

/** The words of the interface the tests press or look for. */
export const ui = {
  it: {
    start: 'Comincia a leggere',
    answer: 'La tua risposta',
    confirm: 'Conferma',
    roll: 'Tira i dadi',
    attack: 'Combatti un assalto',
    goOn: 'Prosegui',
    flee: 'Fuggi',
    restart: 'Ricomincia',
    keep: 'Continua a leggere',
    sheet: 'Scheda del personaggio',
  },
  en: {
    start: 'Start reading',
    answer: 'Your answer',
    confirm: 'Confirm',
    roll: 'Roll the dice',
    attack: 'Fight a round',
    goOn: 'Go on',
    flee: 'Flee',
    restart: 'Start again',
    keep: 'Keep reading',
    sheet: 'Character sheet',
  },
} as const;

/** Moves as `answer:Ada go roll attack flee next`: anything else is the id of a choice. */
function actionOf(move: string): Action {
  if (move.startsWith('answer:')) {
    return { type: 'answer', value: move.slice('answer:'.length) };
  }
  if (move === 'roll' || move === 'attack' || move === 'flee' || move === 'continue') {
    return { type: move };
  }
  return { type: 'choose', choice: move };
}

// With seed 5 the dice let this road reach the best ending, through a check and a fight.
export const TO_THE_BLOOM =
  'answer:Ada read go ferns scarf vent roll down shed oil matches back boiler oil attack attack attack next logbook match up watch';

/** The game in progress that the device has of a book, as the app wrote it. */
export const savedGame = (page: Page, book: string) =>
  page.evaluate(
    (id) =>
      new Promise<string | undefined>((resolve, reject) => {
        const request = indexedDB.open('bivio');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const database = request.result;
          const get = database.transaction('game').objectStore('game').get(id);
          get.onerror = () => reject(get.error);
          get.onsuccess = () => {
            database.close();
            resolve(get.result as string | undefined);
          };
        };
      }),
    book,
  );

export class Reading {
  private state: GameState;
  private readonly seed: number;
  private readonly texts: Record<string, string>;

  constructor(
    readonly page: Page,
    readonly language: Language,
    seed: number,
  ) {
    this.seed = seed;
    this.state = engine.start({ seed });
    this.texts = parseLocale(read(`locales/${language}.json`));
  }

  /** Takes it that earlier games have found these: before the first move. */
  remember(found: Partial<GameMemory>): void {
    const memory = { ...emptyMemory(story.id), ...found };
    this.state = engine.start({ seed: this.seed, memory });
  }

  text(key: string): string {
    return fillPlaceholders(this.texts[key] as string, this.state.variables);
  }

  get article(): Locator {
    return this.page.getByRole('article');
  }

  /** The page shown is the one the book has at this point. */
  async expectPage(): Promise<void> {
    for (const key of engine.text(this.state)) {
      for (const paragraph of this.text(key).split('\n').filter(Boolean)) {
        await expect(this.article).toContainText(paragraph);
      }
    }
  }

  /**
   * The device has the game as it is at this point. A step is shown a few milliseconds before
   * it is written: a page left in between would lose it.
   */
  async expectSaved(): Promise<void> {
    await expect.poll(() => savedGame(this.page, story.id)).toBe(serializeSave(this.state));
  }

  /** The control a reader uses to make a move. */
  private control(action: Action): Locator {
    const words = ui[this.language];
    const button = (name: string) => this.page.getByRole('button', { name, exact: true });
    switch (action.type) {
      case 'answer':
        return this.page.getByRole('textbox', { name: words.answer });
      case 'roll':
        return button(words.roll);
      case 'attack':
        return button(words.attack);
      case 'continue':
        return button(words.goOn);
      case 'flee':
        return button(words.flee);
      case 'choose': {
        const choice = engine.choices(this.state).find(({ id }) => id === action.choice);
        return button(this.text(choice?.textKey as string));
      }
    }
  }

  /** Takes note of moves made elsewhere, without touching the page. */
  follow(moves: string): void {
    for (const move of moves.split(' ')) {
      this.state = engine.reduce(this.state, actionOf(move));
    }
  }

  async play(moves: string, use: 'pointer' | 'keyboard' = 'pointer'): Promise<void> {
    for (const move of moves.split(' ')) {
      const action = actionOf(move);
      const control = this.control(action);
      if (use === 'keyboard') {
        await tabTo(this.page, control);
        if (action.type === 'answer') {
          await this.page.keyboard.type(action.value);
        }
        await this.page.keyboard.press('Enter');
      } else if (action.type === 'answer') {
        await control.fill(action.value);
        await this.page.getByRole('button', { name: ui[this.language].confirm }).click();
      } else {
        await control.click();
      }
      this.state = engine.reduce(this.state, action);
      await this.expectPage();
    }
  }

  get ending(): string {
    const section = story.sections[this.state.sectionId];
    if (this.state.status !== 'ended' || section?.type !== 'ending') {
      throw new Error(`The game has not ended: it is at ${this.state.sectionId}`);
    }
    return this.text(story.endings[section.ending]?.titleKey as string);
  }
}

/**
 * The entry of the demo book in the library. There may be other books, in other languages: tests
 * never count them or take the first.
 */
export function bookEntry(page: Page, language: Language): Locator {
  const texts = parseLocale(read(`locales/${language}.json`));
  const title = page.getByRole('heading', { name: texts[story.titleKey] as string, exact: true });
  return page.getByRole('listitem').filter({ has: title });
}

/** The addresses of the page of the demo book and of its reading. */
export const ABOUT = `#/book/${story.id}`;
export const READ = `${ABOUT}/read`;

/** The answer that keeps what was found, where a new start after an ending is asked about. */
export const keepDiscoveries = (page: Page) =>
  page.getByRole('button', { name: 'Ricomincia e tieni le scoperte', exact: true });

/** A question hears no pointer at first: a test waits, as who reads it does, before answering. */
export const readTheQuestion = (page: Page) => page.waitForTimeout(400);

/**
 * Presses Tab until the control has the focus, as a reader without a pointer would; `Shift+Tab` for
 * one that is before, where going on would pass through a list as long as the books are many.
 */
export async function tabTo(
  page: Page,
  control: Locator,
  key: 'Tab' | 'Shift+Tab' = 'Tab',
): Promise<void> {
  await expect(control).toBeVisible();
  for (let presses = 0; presses < 40; presses += 1) {
    await page.keyboard.press(key);
    if (await control.evaluate((element) => element === document.activeElement)) {
      // Where the focus is must be seen.
      await expect(control).not.toHaveCSS('outline-style', 'none');
      return;
    }
  }
  throw new Error(`The keyboard cannot reach ${String(control)}`);
}

/** Every test fails if the page reports an error, or asks anything of the real counter. */
export const test = base.extend<{ noErrors: undefined; noRealCounts: undefined }>({
  // The browser cannot find the real counter (see the configuration), so nothing reaches it; a
  // build for tests that tried to would be noticed here. Listening changes nothing of the caches.
  noRealCounts: [
    async ({ context }, use) => {
      const counted: string[] = [];
      context.on('request', (request) => {
        if (new URL(request.url()).hostname.endsWith('goatcounter.com')) {
          counted.push(request.url());
        }
      });
      await use(undefined);
      expect(counted).toEqual([]);
    },
    { auto: true },
  ],
  noErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        // Behind the worker the library asks for the averages once it is shown: a test that takes
        // the server away just then makes the browser say so, and the app goes on without them.
        // So it is with what is different in the books, asked for at every start, and with the switch of
        // the adverts.
        const lost =
          /\/(api\/(ratings|adverts)|new-books\/(shelf|awaiting)\.json)$/.test(
            message.location().url,
          ) && message.text().includes('net::ERR_');
        // Without a session the moderation answers as if it were not there, and a wrong key is
        // refused: the browser says each of them.
        const { pathname } = URL.canParse(message.location().url)
          ? new URL(message.location().url)
          : { pathname: '' };
        const refused =
          (pathname.startsWith('/api/moderation/') &&
            /status of (401|404|409)/.test(message.text())) ||
          // So does the server for a book that waits, to who is not its administrator.
          (pathname.startsWith('/new-books/') && message.text().includes('status of 404'));
        if (message.type() === 'error' && !lost && !refused) {
          errors.push(message.text());
        }
      });
      await use(undefined);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

/**
 * Waits for what is fading or changing colour to get there: half way, its contrast is not the one
 * the reader is given. What goes on for ever is not waited for.
 */
const settled = (page: Page) =>
  page.waitForFunction(
    () =>
      document
        .getAnimations()
        .every(
          (animation) =>
            animation.playState !== 'running' ||
            animation.effect?.getComputedTiming().endTime === Infinity,
        ),
    undefined,
    { timeout: 5000 },
  );

/** No serious accessibility problem and no sideways scrolling. */
export async function expectAccessible(page: Page, where: string) {
  await settled(page);
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter(({ impact }) => impact === 'serious' || impact === 'critical');
  expect(
    serious.map(
      ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`,
    ),
    where,
  ).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `sideways scrolling: ${where}`).toBeLessThanOrEqual(0);
}

/** Waits until the whole app is on the device and its worker looks after the page. */
export async function keptForOffline(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

/** The picture has arrived and could be drawn. */
export async function expectDrawn(picture: Locator): Promise<void> {
  await picture.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0),
    )
    .toBe(true);
}
