/** Google's adverts: where they may be, and that nothing is asked of Google anywhere else. */
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCatalogue, type Book } from '../books/catalogue';
import { memoryStore, type SaveStore } from '../saves/store';
import { ADS } from '../support/ads';
import { adsense } from '../support/adsense';
import { adSwitch } from '../support/adSwitch';
import { createDonation } from '../support/donation';
import { takeWord } from '../support/goingOn';
import { catalogueOf, modules } from '../testing/book';
import { pacing } from './adPlaces';
import { App } from './App';

/** Six paragraphs of fifty words, and as many of five. */
const LONG = Array.from({ length: 6 }, () => Array(50).fill('lungo').join(' ')).join('\n');
const SHORT = Array.from({ length: 6 }, () => Array(5).fill('corto').join(' ')).join('\n');
const PAGES = 10;

interface Made {
  minAge?: number;
  /** What a page is, by its number from 1, when it is not a long one. */
  short?: readonly number[];
  pictured?: readonly number[];
  layout?: 'picture';
}

/** A book that is one page after the other. */
function book({ minAge, short = [], pictured = [], layout }: Made = {}): Book {
  const numbers = Array.from({ length: PAGES }, (_, index) => index + 1);
  const found = modules(
    'grown',
    {
      formatVersion: 1,
      id: 'grown',
      baseLanguage: 'it',
      titleKey: 'title',
      ...(layout && { layout }),
      ...(minAge !== undefined && { audience: { minAge } }),
      start: 'p1',
      stats: {},
      items: {},
      keywords: [],
      endings: { end: { titleKey: 'title' } },
      sections: {
        ...Object.fromEntries(
          numbers.map((number) => [
            `p${number}`,
            {
              type: 'choices',
              textKey: short.includes(number) ? 'short' : 'long',
              ...(pictured.includes(number) && { image: { src: 'images/a.svg', altKey: 'title' } }),
              choices: [
                { id: 'on', textKey: 'on', to: number === PAGES ? 'end' : `p${number + 1}` },
                { id: 'out', textKey: 'out', to: 'end' },
              ],
            },
          ]),
        ),
        end: { type: 'ending', textKey: 'long', ending: 'end' },
      },
    },
    { it: { title: 'Per grandi', long: LONG, short: SHORT, on: 'Avanti', out: 'Fine' } },
  );
  const [made] = loadCatalogue(found.stories, found.locales).books;
  return made as Book;
}

const address = (search: string, hash = '') =>
  window.history.replaceState(null, '', `/${search}${hash}`);

/** What is put in the head, held back: nothing is ever asked of Google by a test. */
let added: HTMLScriptElement[];
const arrive = () => act(() => added[0]?.onload?.(new Event('load')));
const refuse = () => act(() => added[0]?.onerror?.(new Event('error')));
let pushed: number;
/** What the server of the app says of the switch: on, unless a test turns it. */
const switched = vi.fn<() => Promise<Response>>();
const turn = (adverts: string) =>
  switched.mockImplementation(async () => Response.json({ adverts }));

beforeEach(async () => {
  turn('on');
  vi.stubGlobal('fetch', (input: RequestInfo | URL) =>
    String(input).endsWith('/api/adverts') ? switched() : Promise.reject(new Error('No network')),
  );
  adSwitch.reset();
  // Known already, as after the page of another book: the wait for it has tests of its own.
  await adSwitch.now();
  switched.mockClear();
  address('?ads=adsense', '#/book/grown');
  added = [];
  pushed = 0;
  window.adsbygoogle = { push: () => (pushed += 1) };
  vi.spyOn(document.head, 'append').mockImplementation((...nodes) => {
    added.push(...(nodes as HTMLScriptElement[]));
  });
});
afterEach(() => {
  // First: what is still drawn would ask again.
  cleanup();
  adsense.reset();
  adSwitch.reset();
  vi.unstubAllGlobals();
  pacing.reset();
  delete window.adsbygoogle;
  delete window.googlefc;
  address('');
});

function app(of: Made = { minAge: 18 }, waiting = false, store: SaveStore = memoryStore()) {
  const catalogue = catalogueOf(book(of));
  render(
    <App
      catalogue={{ ...catalogue, books: catalogue.books.map((one) => ({ ...one, waiting })) }}
      openStore={async () => store}
      newSeed={() => 1}
      preferredLanguages={['it']}
      donation={createDonation({ storage: localStorage })}
    />,
  );
  return userEvent.setup();
}

const unit = () => document.querySelector<HTMLElement>('.ad-unit');
const start = () => screen.findByRole('button', { name: 'Comincia a leggere' });
const go = (user: ReturnType<typeof userEvent.setup>, name = 'Avanti') =>
  user.click(screen.getByRole('button', { name }));

/** Reads on to the last page, and says on which there was an advert. */
async function readAll(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await start());
  const shown: number[] = [];
  for (let page = 1; page <= PAGES; page += 1) {
    if (unit()) {
      shown.push(page);
    }
    await go(user);
  }
  return shown;
}

describe('with no number of a unit, as the app is published', () => {
  it('asks nothing of Google, from the library to an ending, and has no place for it', async () => {
    address('', '#/book/grown');
    const user = app();
    await start();
    expect(unit()).toBeNull();
    expect(await readAll(user)).toEqual([]);
    await screen.findByRole('region', { name: 'Sostieni Bivio' });
    expect(unit()).toBeNull();
    act(() => void (window.location.hash = '#/about'));
    await screen.findByRole('heading', { level: 1, name: 'Informazioni su Bivio' });

    expect(added).toEqual([]);
    expect(window.googlefc).toBeUndefined();
    expect(screen.queryByRole('heading', { name: 'Pubblicità' })).toBeNull();
  });
});

describe('on the page of a book', () => {
  it('there is one, last, for a book for adults', async () => {
    app();
    await start();
    const place = unit() as HTMLElement;

    expect(document.querySelectorAll('.ad-unit')).toHaveLength(1);
    const introduction = document.querySelector('.introduction') as HTMLElement;
    expect(introduction.compareDocumentPosition(place)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(within(place).getByText('Pubblicità')).toBeTruthy();
    const ins = place.querySelector('ins') as HTMLElement;
    expect(ins.dataset).toMatchObject({ adClient: ADS.adsense.client, adtest: 'on' });
    expect(added).toHaveLength(1);

    expect(pushed).toBe(0);
    arrive();
    expect(pushed).toBe(1);
  });

  it('asks for the unit by its number, in a size that is not for Google to choose', async () => {
    const { slot } = ADS.adsense;
    ADS.adsense.slot = '7323866214';
    try {
      app();
      await start();
      const ins = unit()?.querySelector('ins') as HTMLElement;
      expect(ins.dataset).toMatchObject({ adSlot: '7323866214', fullWidthResponsive: 'false' });
      expect(ins.dataset.adFormat).toBeUndefined();
      const { display, width, maxWidth, height } = ins.style;
      expect([display, width, maxWidth, height]).toEqual([
        'inline-block',
        '100%',
        '300px',
        '250px',
      ]);
    } finally {
      ADS.adsense.slot = slot;
    }
  });

  it('is a band on a phone and a rectangle beside the text on a wide screen', async () => {
    const wide = vi.spyOn(window, 'matchMedia');
    for (const [matches, shape, height] of [
      [false, 'banner', '100px'],
      [true, 'rectangle', '250px'],
    ] as const) {
      wide.mockReturnValue({ matches, addEventListener() {}, removeEventListener() {} } as never);
      app();
      await start();
      expect(unit()?.dataset.shape).toBe(shape);
      expect(unit()?.querySelector('ins')?.style.height).toBe(height);
      document.body.replaceChildren();
    }
  });

  it.each<[string, Made, boolean]>([
    ['for 14 and up', { minAge: 14 }, false],
    ['for 17 and up', { minAge: 17 }, false],
    ['that declares no age', {}, false],
    ['of pictures, whatever its age', { minAge: 18, layout: 'picture' }, false],
    ['that waits to be published', { minAge: 18 }, true],
  ])('there is none for a book %s, nor in it', async (_label, made, waiting) => {
    const user = app(made, waiting);
    await start();
    expect(unit()).toBeNull();
    // As if the script were there already, brought by another book.
    act(() => adsense.load());
    arrive();
    added = [];

    expect(await readAll(user)).toEqual([]);
    expect(unit()).toBeNull();
    expect(added).toEqual([]);
  });

  it('there is none with no network, and none comes with it', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const user = app();
    await start();
    expect(unit()).toBeNull();
    online.mockReturnValue(true);
    act(() => void window.dispatchEvent(new Event('online')));
    expect(unit()).toBeNull();
    online.mockReturnValue(false);
    expect(await readAll(user)).toEqual([]);
    expect(unit()).toBeNull();
    expect(added).toEqual([]);
  });

  it('keeps its room, empty, when the network goes', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    app();
    await start();
    arrive();
    online.mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event('offline')));
    expect(unit()?.dataset.hushed).toBe('true');
  });

  it('goes without a trace when the script is refused, and does not come back', async () => {
    const user = app();
    await start();
    refuse();
    expect(unit()).toBeNull();

    expect(await readAll(user)).toEqual([]);
    expect(unit()).toBeNull();
    expect(added).toHaveLength(1);
  });

  it('goes, with nothing asked for it, where something hides the adverts', async () => {
    const hiding = document.createElement('style');
    hiding.textContent = 'ins.adsbygoogle { display: none !important }';
    document.head.appendChild(hiding);
    try {
      app();
      await start();
      expect(unit()).not.toBeNull();
      arrive();
      expect(unit()).toBeNull();
      expect(pushed).toBe(0);
      expect(adsense.state()).toBe('failed');
    } finally {
      hiding.remove();
    }
  });

  it('goes when Google has nothing to put in it', async () => {
    app();
    await start();
    arrive();
    (unit()?.querySelector('ins') as HTMLElement).dataset.adStatus = 'unfilled';
    await vi.waitFor(() => expect(unit()).toBeNull());
  });
});

describe('the switch of the author', () => {
  /** A minute later, or more, the page is looked at again. */
  const later = async () => {
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 60_000);
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  };
  const toPage = async (user: ReturnType<typeof userEvent.setup>, last: number) => {
    await user.click(await start());
    for (let page = 1; page < last; page += 1) {
      await go(user);
    }
  };

  it('is asked before Google is: until it answers there is the room alone', async () => {
    adSwitch.reset();
    let answer: (said: Response) => void = () => undefined;
    switched.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    app();
    await start();
    expect(unit()?.dataset.hushed).toBe('true');
    expect(switched).toHaveBeenCalledTimes(1);
    expect(added).toEqual([]);

    await act(async () => answer(Response.json({ adverts: 'on' })));
    await vi.waitFor(() => expect(added).toHaveLength(1));
    expect(unit()?.dataset.hushed).toBeUndefined();
    arrive();
    expect(pushed).toBe(1);
  });

  it.each<[string, () => Promise<Response>]>([
    ['off', async () => Response.json({ adverts: 'off' })],
    ['not there', async () => new Response('', { status: 404 })],
    ['not to be had', async () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('when it is %s, the place goes and nothing is asked of Google', async (_name, answer) => {
    adSwitch.reset();
    switched.mockImplementation(answer);
    const user = app();
    await start();
    await vi.waitFor(() => expect(unit()).toBeNull());
    expect(await readAll(user)).toEqual([]);
    await screen.findByRole('region', { name: 'Sostieni Bivio' });
    expect(unit()).toBeNull();
    expect(added).toEqual([]);
    // As if there had never been one: the ending is not set beside an empty place.
    expect(document.querySelector('.ad-beside')).toBeNull();
    // Nor again at each page.
    expect(switched).toHaveBeenCalledTimes(1);
  });

  describe('when it answers only once the reader has gone elsewhere', () => {
    const goTo = (hash: string) =>
      act(() => {
        window.location.hash = hash;
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
    const library = () => vi.waitFor(() => expect(document.querySelector('.books')).not.toBeNull());
    const elsewhere = [
      ['a book for children', '#/book/grown', () => start()],
      ['the library', '#/', () => library()],
    ] as const;
    let answer: (said: Response) => void;
    beforeEach(() => {
      adSwitch.reset();
      switched.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    });
    const on = () => act(async () => answer(Response.json({ adverts: 'on' })));

    it.each(elsewhere)(
      'the choices asked for in the page about the app bring no script to %s',
      async (_name, to, there) => {
        address('?ads=adsense', '#/about');
        const user = app({ minAge: 8 });
        await user.click(await screen.findByRole('button', { name: /Rivedi le scelte/ }));
        expect(switched).toHaveBeenCalledTimes(1);
        goTo(to);
        await there();

        await on();
        expect(adSwitch.state()).toBe('on');
        expect(added).toEqual([]);
        expect(window.googlefc).toBeUndefined();
      },
    );

    it('nor to the same page, when it has been left and come back to', async () => {
      address('?ads=adsense', '#/about');
      const user = app({ minAge: 8 });
      await user.click(await screen.findByRole('button', { name: /Rivedi le scelte/ }));
      goTo('#/');
      goTo('#/about');
      await screen.findByRole('button', { name: /Rivedi le scelte/ });
      await on();
      expect(added).toEqual([]);
    });

    it('nor does the place of an advert, to the library', async () => {
      app();
      await start();
      expect(switched).toHaveBeenCalledTimes(1);
      goTo('#/');
      await library();
      await on();
      expect(adSwitch.state()).toBe('on');
      expect(added).toEqual([]);
    });
  });

  it('is waited for by an advert whose script is there already', async () => {
    const user = app();
    await start();
    arrive();
    expect(pushed).toBe(1);
    await toPage(user, 1);
    adSwitch.reset();
    let answer: (said: Response) => void = () => undefined;
    switched.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    await go(user, 'Fine');
    await vi.waitFor(() => expect(unit()?.dataset.place).toBe('ending'));
    expect(unit()?.dataset.hushed).toBe('true');
    expect(pushed).toBe(1);
    await act(async () => answer(Response.json({ adverts: 'on' })));
    await vi.waitFor(() => expect(pushed).toBe(2));
  });

  it.each<[string, Made, string]>([
    ['in a book for 17 and up', { minAge: 17 }, '#/book/grown'],
    ['in a book of pictures', { minAge: 18, layout: 'picture' }, '#/book/grown'],
    ['in the library', { minAge: 18 }, '#/'],
    ['in the page about the app', { minAge: 18 }, '#/about'],
  ])('is not asked %s', async (_name, made, hash) => {
    adSwitch.reset();
    address('?ads=adsense', hash);
    app(made);
    await screen.findAllByRole('heading', { level: 1 });
    await act(async () => {});
    expect(switched).not.toHaveBeenCalled();
  });

  it('is not asked where the browser asks not to be tracked, nor with no network', async () => {
    adSwitch.reset();
    const signal = vi.spyOn(navigator, 'doNotTrack', 'get').mockReturnValue('1');
    app();
    await start();
    document.body.replaceChildren();
    signal.mockReturnValue(null);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    app();
    await start();
    expect(switched).not.toHaveBeenCalled();
  });

  it('takes away an advert that is there, and brings none back to that screen', async () => {
    const user = app();
    await start();
    arrive();
    turn('off');
    await later();
    await vi.waitFor(() => expect(unit()).toBeNull());
    turn('on');
    switched.mockClear();
    await later();
    expect(unit()).toBeNull();
    // A place that has gone asks no more.
    expect(switched).not.toHaveBeenCalled();
    // The next has one again.
    await user.click(await start());
    await go(user, 'Fine');
    await vi.waitFor(() => expect(unit()?.dataset.place).toBe('ending'));
  });

  it('empties the room in a page that is read, and the text stays where it is', async () => {
    const user = app();
    await start();
    arrive();
    await toPage(user, 4);
    expect(unit()?.querySelector('ins')).not.toBeNull();
    turn('off');
    await later();
    await vi.waitFor(() => expect(unit()?.dataset.hushed).toBe('true'));
    // What may be doing harm is not only hidden.
    expect(unit()?.querySelector('ins')).toBeNull();
    for (let page = 4; page < PAGES; page += 1) {
      await go(user);
      expect(unit()).toBeNull();
    }
  });

  it('is asked while a book is read, so that the next page has none, and then one again', async () => {
    const user = app();
    await start();
    arrive();
    await toPage(user, 2);
    turn('off');
    await later();
    await go(user);
    await go(user);
    expect(unit()).toBeNull();
    turn('on');
    await later();
    await go(user);
    expect(unit()?.dataset.place).toBe('page');
  });
});

describe('the age of its readers', () => {
  // All of them are adults: there is nothing to ask Google on behalf of anybody younger.
  it('is not told to Google', async () => {
    app();
    await start();
    expect(unit()?.querySelector('ins')?.dataset.tagForAgeTreatment).toBeUndefined();
  });
});

describe('where the browser asks not to be tracked', () => {
  beforeEach(() => {
    vi.spyOn(navigator, 'doNotTrack', 'get').mockReturnValue('1');
  });

  it('nothing is asked of Google, from the page of a book to an ending', async () => {
    const user = app();
    await start();
    expect(unit()).toBeNull();
    expect(await readAll(user)).toEqual([]);
    await screen.findByRole('region', { name: 'Sostieni Bivio' });
    expect(unit()).toBeNull();
    expect(added).toEqual([]);
  });

  it('the page about the app says so, and has nothing that would ask', async () => {
    address('?ads=adsense', '#/about');
    app();
    await screen.findByText(/^Il tuo browser chiede di non essere tracciato: niente annunci/);
    expect(screen.queryByRole('button', { name: /Rivedi le scelte/ })).toBeNull();
    expect(added).toEqual([]);
  });
});

describe('leaving a book that has brought the script', () => {
  let reload: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    reload = vi.spyOn(adsense, 'reload').mockImplementation(() => undefined);
  });
  const goTo = (hash: string) =>
    act(() => {
      window.location.hash = hash;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });

  it.each([
    ['the library', '#/'],
    ['another book', '#/book/fable'],
    ['the page about the app', '#/about'],
  ])('loads the page anew, and draws nothing before: %s', async (_name, to) => {
    app();
    await start();
    goTo(to);
    expect(screen.queryByRole('heading')).toBeNull();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it('is not going from its page to the reading of it, to the opinions and back', async () => {
    const user = app();
    await user.click(await start());
    goTo('#/book/grown/opinions');
    goTo('#/book/grown');
    await screen.findByRole('button', { name: 'Continua a leggere' });
    expect(reload).not.toHaveBeenCalled();
  });

  it('does nothing when the script was never asked for, or was refused', async () => {
    app({ minAge: 17 });
    await start();
    goTo('#/about');
    await screen.findByRole('heading', { level: 1, name: 'Informazioni su Bivio' });
    document.body.replaceChildren();

    address('?ads=adsense', '#/book/grown');
    app();
    await start();
    refuse();
    goTo('#/about');
    await screen.findByRole('heading', { level: 1, name: 'Informazioni su Bivio' });
    expect(reload).not.toHaveBeenCalled();
  });

  it('waits for what is being written, and not for ever', async () => {
    let written = () => {};
    const inner = memoryStore();
    const slow = { ...inner, write: vi.fn(inner.write) };
    const user = app({ minAge: 18 }, false, slow);
    await start();
    slow.write.mockImplementation(async (...change) => {
      await new Promise<void>((resolve) => (written = resolve));
      return inner.write(...change);
    });
    await user.click(await start());
    expect(slow.write).toHaveBeenCalled();
    goTo('#/');
    await act(async () => {});
    expect(reload).not.toHaveBeenCalled();
    await act(async () => written());
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it('waits three seconds at most for a write that never ends', async () => {
    const inner = memoryStore();
    const slow = { ...inner, write: vi.fn(inner.write) };
    const user = app({ minAge: 18 }, false, slow);
    await start();
    slow.write.mockImplementation(() => new Promise(() => undefined));
    await user.click(await start());
    vi.useFakeTimers();
    try {
      goTo('#/');
      await act(() => vi.advanceTimersByTimeAsync(2_900));
      expect(reload).not.toHaveBeenCalled();
      await act(() => vi.advanceTimersByTimeAsync(200));
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves word to the page that comes, of what the device may not have kept', async () => {
    app();
    await start();
    goTo('#/');
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(takeWord()).toEqual({
      language: 'it',
      uncounted: false,
      invited: false,
      pointed: false,
    });
  });

  it('says in it that the invitation to donate has been made', async () => {
    const user = app();
    await user.click(await start());
    await go(user, 'Fine');
    await screen.findByRole('region', { name: 'Sostieni Bivio' });
    goTo('#/');
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(takeWord()).toMatchObject({ invited: true });
  });

  it('says in it whether the reader was pointing, or using the keys', async () => {
    const user = app();
    await user.pointer({ keys: '[MouseLeft]', target: (await start()).parentElement as Element });
    goTo('#/');
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(takeWord()).toMatchObject({ pointed: true });

    goTo('#/book/grown');
    await start();
    await user.keyboard('{Tab}');
    goTo('#/');
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
    expect(takeWord()).toMatchObject({ pointed: false });
  });

  it('with no network to load it from, says so and waits, with the way back', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const network = (there: boolean) => {
      online.mockReturnValue(there);
      act(() => void window.dispatchEvent(new Event(there ? 'online' : 'offline')));
    };
    app();
    await start();
    network(false);
    goTo('#/');
    const title = await screen.findByRole('heading', { level: 1, name: 'Serve la rete' });
    expect(document.activeElement).toBe(title);
    expect(document.title).toBe('Serve la rete');
    // Nothing of where the reader was going.
    expect(document.querySelector('.books')).toBeNull();
    expect(reload).not.toHaveBeenCalled();

    const back = screen.getByRole('link', { name: 'Torna indietro' });
    expect(back.getAttribute('href')).toBe('#/book/grown');
    goTo('#/book/grown');
    await start();
    expect(document.title).toMatch(/^Per grandi/);
    expect(reload).not.toHaveBeenCalled();

    goTo('#/');
    await screen.findByRole('heading', { level: 1, name: 'Serve la rete' });
    network(true);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(document.querySelector('.books')).toBeNull();
  });

  it('with no network, loads it from the device when the app is kept there', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { controller: {} },
    });
    try {
      app();
      await start();
      online.mockReturnValue(false);
      act(() => void window.dispatchEvent(new Event('offline')));
      goTo('#/');
      await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    } finally {
      Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });

  it('is the same for the page about the app, once the choices were asked for', async () => {
    address('?ads=adsense', '#/about');
    const user = app();
    await user.click(await screen.findByRole('button', { name: /Rivedi le scelte/ }));
    expect(added).toHaveLength(1);
    goTo('#/');
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it('with no network, does not speak of a book to who leaves the page about the app', async () => {
    address('?ads=adsense', '#/about');
    const user = app();
    await user.click(await screen.findByRole('button', { name: /Rivedi le scelte/ }));
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event('offline')));
    goTo('#/');
    await screen.findByRole('heading', { level: 1, name: 'Serve la rete' });
    expect(document.title).toBe('Serve la rete');
    expect(screen.getByText(/deve ricaricare la pagina/).textContent).not.toMatch(/libro/);
    expect(screen.getByRole('link', { name: 'Torna indietro' }).getAttribute('href')).toBe(
      '#/about',
    );
    goTo('#/about');
    await screen.findByRole('heading', { level: 1, name: 'Informazioni su Bivio' });
    expect(document.title).toBe('Informazioni su Bivio');
  });
});

describe('in the library', () => {
  it('there is none, and nothing is asked of Google', async () => {
    address('?ads=adsense');
    ADS.slots.library.enabled = true;
    app();
    await screen.findByRole('heading', { name: 'Per grandi' });
    ADS.slots.library.enabled = false;
    expect(document.querySelector('.ad-unit, .ad-slot')).toBeNull();
    expect(added).toEqual([]);
  });
});

describe('in the pages that are read', () => {
  const ready = async (made?: Made) => {
    const user = app(made);
    await start();
    arrive();
    return user;
  };

  it('there is one in the middle of a long page, one page in four at most', async () => {
    expect(await readAll(await ready())).toEqual([4, 8]);
  });

  it('is between two paragraphs, apart from the choices', async () => {
    const user = await ready();
    await user.click(await start());
    for (let page = 1; page < 4; page += 1) {
      await go(user);
    }
    const place = unit() as HTMLElement;
    const paragraphs = [...(place.parentElement?.children ?? [])];
    expect(place.parentElement).toBe(screen.getByRole('article'));
    expect(paragraphs.indexOf(place)).toBe(3);
    expect(paragraphs).toHaveLength(7);
    expect(place.dataset.shape).toBe('rectangle');
    expect(document.querySelectorAll('.ad-unit')).toHaveLength(1);
  });

  it('waits for a long page, with no picture', async () => {
    expect(await readAll(await ready({ minAge: 18, short: [4, 5], pictured: [6] }))).toEqual([7]);
  });

  it('there is none as long as the script is not there, which a page never asks for', async () => {
    address('?ads=adsense', '#/book/grown/read');
    const user = app();
    await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
    added = [];
    for (let page = 1; page < 5; page += 1) {
      expect(unit()).toBeNull();
      await go(user);
    }
    expect(added).toEqual([]);
  });

  it('keeps its room when nothing comes for it, so that the text does not move', async () => {
    const user = await ready();
    await user.click(await start());
    for (let page = 1; page < 4; page += 1) {
      await go(user);
    }
    const ins = unit()?.querySelector('ins') as HTMLElement;
    ins.dataset.adStatus = 'unfilled';
    await vi.waitFor(() => expect(unit()?.dataset.hushed).toBe('true'));
  });

  it('gives the empty room back only where taking it moves nothing that is read', async () => {
    let seen: IntersectionObserverCallback = () => {};
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(tell: IntersectionObserverCallback) {
          seen = tell;
        }
        observe() {}
        disconnect() {}
      },
    );
    const see = (isIntersecting: boolean, top: number) =>
      act(() =>
        seen(
          [{ isIntersecting, boundingClientRect: { top } } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        ),
      );
    const user = await ready();
    await user.click(await start());
    for (let page = 1; page < 4; page += 1) {
      await go(user);
    }
    (unit()?.querySelector('ins') as HTMLElement).dataset.adStatus = 'unfilled';
    await vi.waitFor(() => expect(unit()?.dataset.hushed).toBe('true'));
    // Under the eyes, then above them: the text below would move.
    see(true, 300);
    expect(unit()).not.toBeNull();
    see(false, -600);
    expect(unit()).not.toBeNull();
    see(false, 900);
    expect(unit()).toBeNull();
  });
});

describe('at an ending', () => {
  it('there is one, under the invitation, and none in the text above', async () => {
    const user = app();
    await user.click(await start());
    await go(user, 'Fine');

    const invite = await screen.findByRole('region', { name: 'Sostieni Bivio' });
    const place = unit() as HTMLElement;
    expect(invite.compareDocumentPosition(place)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(document.querySelectorAll('.ad-unit')).toHaveLength(1);
  });
});

describe('the page about the app, with the adverts of Google', () => {
  const about = async () => {
    address('?ads=adsense', '#/about');
    const user = app();
    await screen.findByRole('heading', { name: 'Pubblicità' });
    return user;
  };
  const review = { name: 'Rivedi le scelte sulla pubblicità' };

  it('says who shows them and what is collected', async () => {
    await about();
    const text = screen.getByRole('main').textContent;
    expect(text).toContain('Google AdSense');
    // The button is named where it is spoken of, as the same words are read on a page without one.
    expect(text).toContain('o se premi «Rivedi le scelte sulla pubblicità».');
    expect(text).toContain('cookie');
    expect(text).toContain('Nei libri per adulti');
    expect(text).not.toMatch(/1[4-7] anni/);
    expect(screen.getByRole('link', { name: 'Come Google usa i dati' }).getAttribute('href')).toBe(
      'https://policies.google.com/technologies/partner-sites',
    );
    // Only reading it asks nothing.
    expect(added).toEqual([]);
  });

  it('opens the choices again', async () => {
    const user = await about();
    const review_ = vi.spyOn(adsense, 'review').mockResolvedValue(true);
    await user.click(screen.getByRole('button', review));
    expect(review_).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/non si è aperto/i)).toBeNull();
  });

  it('opens nothing while the author has the adverts off, and says so', async () => {
    adSwitch.reset();
    turn('off');
    const user = await about();
    await user.click(screen.getByRole('button', review));
    await screen.findByText(/annunci sono sospesi/i);
    expect(added).toEqual([]);
    expect(screen.queryByText(/non si è aperto/i)).toBeNull();
  });

  it('says so when they cannot be opened', async () => {
    const user = await about();
    vi.spyOn(adsense, 'review').mockResolvedValue(false);
    await user.click(screen.getByRole('button', review));
    await screen.findByText(/non si è aperto/i);
  });
});
