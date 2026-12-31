/** What a picture book changes for a child of six, and leaves to the other books. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadCatalogue } from '../books/catalogue';
import { memoryStore, type SaveStore } from '../saves/store';
import { App } from './App';

type Json = Record<string, unknown>;

const image = { src: 'images/one.svg', altKey: 'alt' };
const picture = { layout: 'picture' };

const document = (extra: Json): Json => ({
  formatVersion: 1,
  id: 'little',
  baseLanguage: 'it',
  titleKey: 'title',
  start: 'start',
  keywords: ['pino'],
  keywordNames: { pino: 'friend' },
  endings: { home: { titleKey: 'ending.home' } },
  sections: {
    start: {
      type: 'choices',
      textKey: 'start.text',
      image,
      choices: [{ id: 'go', textKey: 'go', to: 'road' }],
    },
    road: {
      type: 'choices',
      textKey: 'road.text',
      image,
      onEnter: [{ type: 'addKeyword', keyword: 'pino' }],
      choices: [{ id: 'on', textKey: 'on', to: 'home' }],
    },
    home: { type: 'ending', textKey: 'home.text', image, ending: 'home' },
  },
  ...extra,
});

const texts = {
  title: 'La ghianda',
  friend: 'Pino',
  'ending.home': 'A casa',
  'start.text': 'HIC!\nBobo fa: «Hic!» piano.',
  'road.text': 'La strada.',
  'home.text': 'A casa.',
  go: 'Vai',
  on: 'Avanti',
  alt: 'Un bosco',
};

async function read(
  extra: Json = {},
  more: Record<string, string> = {},
  store: SaveStore = memoryStore(),
) {
  const catalogue = loadCatalogue(
    { '/stories/little/story.json': document(extra) },
    { '/stories/little/locales/it.json': { ...texts, ...more } },
    { '/stories/little/images/one.svg': '/one.svg' },
  );
  const user = userEvent.setup();
  render(
    <App
      catalogue={catalogue}
      openStore={async () => store}
      newSeed={() => 1}
      preferredLanguages={['it-IT']}
    />,
  );
  await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
  await screen.findByRole('navigation');
  return user;
}

const button = (name: string) => screen.queryByRole('button', { name });
const press = (user: ReturnType<typeof userEvent.setup>, name: string) =>
  user.click(screen.getByRole('button', { name }));
const before = (first: Element, second: Element) =>
  Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '#/book/little');
});

describe('what has changed', () => {
  it.each([
    [picture, false],
    [{}, true],
  ])('is told before the page, or in pictures after it: %j', async (extra, first) => {
    const user = await read(extra);
    await press(user, 'Vai');

    expect(before(screen.getByRole('status'), screen.getByRole('article'))).toBe(first);
    expect(screen.getByRole('status').textContent).toContain('Annotato: Pino');
  });

  it('is told in the words of the book, when it has its own', async () => {
    const user = await read(picture, { 'ui.changes.noteAdded': 'Nuovo amico: {note}!' });
    await press(user, 'Vai');

    expect(screen.getByRole('status').textContent).toBe('Nuovo amico: Pino!');
    expect(screen.getByRole('status').querySelector('li[lang="it"]')).not.toBeNull();
  });

  const items = {
    'ui.changes.gained': 'Prendi: {name}',
    'ui.changes.lost': 'Perdi: {name}',
    'ui.changes.noteRemoved': 'Addio, {note}',
  };
  const step = (onEnter: Json[]) => ({
    ...picture,
    items: { acorn: { nameKey: 'item' } },
    sections: {
      start: {
        type: 'choices',
        textKey: 'start.text',
        image,
        onEnter: [
          { type: 'addKeyword', keyword: 'pino' },
          { type: 'addItem', item: 'acorn' },
        ],
        choices: [{ id: 'go', textKey: 'go', to: 'road' }],
      },
      road: {
        type: 'choices',
        textKey: 'road.text',
        image,
        onEnter,
        choices: [{ id: 'on', textKey: 'on', to: 'home' }],
      },
      home: { type: 'ending', textKey: 'home.text', image, ending: 'home' },
    },
  });

  it.each([
    [[{ type: 'addItem', item: 'acorn' }], 'Prendi: Ghianda'],
    [[{ type: 'removeItem', item: 'acorn' }], 'Perdi: Ghianda'],
    [[{ type: 'removeKeyword', keyword: 'pino' }], 'Addio, Pino'],
    // More than one is counted, which the sentence of the book cannot do.
    [[{ type: 'addItem', item: 'acorn', quantity: 2 }], 'Ottieni: Ghianda × 2'],
  ])('is told of things got and lost: %j', async (onEnter, said) => {
    const user = await read(step(onEnter), { ...items, item: 'Ghianda' });
    await press(user, 'Vai');

    expect(screen.getByRole('status').textContent).toBe(said);
  });
});

describe('the panels of a book', () => {
  const own = {
    'ui.sheet.open': 'La borsa',
    'ui.sheet.close': 'Chiudi la borsa',
    'ui.sheet.title': 'La borsa di Bobo',
    'ui.sheet.notes': 'Gli amici',
  };

  it('have the names the book gives them', async () => {
    const user = await read(picture, own);
    await press(user, 'Vai');
    await press(user, 'La borsa');

    const sheet = screen.getByRole('complementary', { name: 'La borsa di Bobo' });
    expect(within(sheet).getByRole('heading', { name: 'Gli amici' })).toBeTruthy();
  });

  it('open over the page in a picture book, and give the focus back', async () => {
    const user = await read(picture, own);
    await press(user, 'La borsa');

    const panel = screen.getByRole('dialog', { name: 'La borsa di Bobo' });
    const sheet = within(panel).getByRole('complementary', { name: 'La borsa di Bobo' });
    const named = window.document.getElementById(sheet.getAttribute('aria-labelledby') ?? '');
    expect(named?.getAttribute('lang')).toBe('it');
    await press(user, 'Chiudi la borsa');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(window.document.activeElement?.textContent).toBe('La borsa');
  });

  it('say the language of the names the book gives them', async () => {
    const user = await read(picture, own);
    await press(user, 'La borsa');

    const panel = screen.getByRole('dialog');
    const title = within(panel).getByRole('heading', { name: 'La borsa di Bobo' });
    expect(title.querySelector('[lang="it"]')?.textContent).toBe('La borsa di Bobo');
    expect(
      within(panel).getByRole('button', { name: 'Chiudi la borsa' }).querySelector('[lang="it"]'),
    ).not.toBeNull();
  });

  it('name their headings as the book does', async () => {
    const user = await read(
      {
        stats: { luck: { nameKey: 'friend', initial: 1 } },
        items: { acorn: { nameKey: 'friend' } },
      },
      { 'ui.sheet.stats': 'Che sai fare', 'ui.sheet.items': 'Nella borsa' },
    );
    await press(user, 'Vai');

    const sheet = screen.getByRole('complementary');
    expect(within(sheet).getByRole('heading', { name: 'Che sai fare' })).toBeTruthy();
    expect(within(sheet).getByRole('heading', { name: 'Nella borsa' })).toBeTruthy();
  });

  it('keep the names of the app otherwise', async () => {
    const user = await read();
    await press(user, 'Vai');

    expect(screen.getByRole('complementary', { name: 'Scheda del personaggio' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Appunti' })).toBeTruthy();
  });
});

describe('the sounds of a book', () => {
  it('stand out in their two sizes, the text staying one and whole', async () => {
    await read({ sounds: { big: ['HIC!'], small: ['Hic!'] } });

    const page = screen.getByRole('article');
    expect(page.textContent).toBe('HIC!Bobo fa: «Hic!» piano.');
    const sounds = [...page.querySelectorAll('.sound')];
    expect(sounds.map((sound) => [sound.textContent, sound.getAttribute('data-size')])).toEqual([
      ['HIC!', 'big'],
      ['Hic!', 'small'],
    ]);
    expect(sounds.every((sound) => !sound.hasAttribute('aria-label'))).toBe(true);
  });
});

describe('what undoes a reading', () => {
  it('is behind two steps for grown-ups in a picture book', async () => {
    const user = await read(picture);

    expect(button('Salvataggi')).toBeNull();
    expect(button('Ricomincia')).toBeNull();
    await press(user, 'Per i grandi');
    const gate = screen.getByRole('dialog', { name: 'Per i grandi' });
    expect(within(gate).queryByRole('button', { name: 'Salvataggi' })).toBeNull();
    expect(window.document.activeElement?.textContent).toBe('Torna al libro');

    await press(user, 'Sono un grande');
    expect(within(gate).getByRole('link', { name: 'Torna alla libreria' })).toBeTruthy();
    await press(user, 'Ricomincia');
    expect(screen.getByRole('dialog', { name: 'Ricominciare?' })).toBeTruthy();
  });

  it('opens the saves, and closes on the way back', async () => {
    const user = await read(picture);

    await press(user, 'Per i grandi');
    await press(user, 'Torna al libro');
    expect(screen.queryByRole('dialog')).toBeNull();

    await press(user, 'Per i grandi');
    await press(user, 'Sono un grande');
    await press(user, 'Salvataggi');
    expect(screen.getByRole('dialog', { name: 'Salvataggi' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Per i grandi' })).toBeNull();
  });

  it('is behind the same steps on the page of the book', async () => {
    const user = await read(picture);
    await press(user, 'Per i grandi');
    await press(user, 'Sono un grande');
    await press(user, 'Salvataggi');
    await user.type(screen.getByRole('textbox', { name: 'Nome del salvataggio' }), 'Prima');
    await press(user, 'Salva');
    await screen.findByRole('button', { name: /^Carica/ });
    await press(user, 'Chiudi');
    await press(user, 'Vai');
    window.history.back();
    await screen.findByRole('button', { name: 'Continua a leggere' });

    for (const name of ['Ricomincia', 'Salvataggi', 'Dimentica tutto']) {
      expect(button(name)).toBeNull();
    }
    await press(user, 'Per i grandi');
    await press(user, 'Sono un grande');
    const gate = screen.getByRole('dialog', { name: 'Per i grandi' });
    for (const name of ['Ricomincia', 'Salvataggi', 'Dimentica tutto']) {
      expect(within(gate).getByRole('button', { name })).toBeTruthy();
    }
    await press(user, 'Ricomincia');
    expect(screen.getByRole('dialog', { name: 'Ricominciare?' })).toBeTruthy();
  });

  it('is told to whoever reads when the game is not kept', async () => {
    const store = { ...memoryStore(), write: () => Promise.reject(new Error('blocked')) };
    await read(picture, {}, store);

    expect((await screen.findByText(/^Non salvata/)).closest('dialog')).toBeNull();
  });

  it('stays at hand in the other books', async () => {
    await read();

    expect(button('Salvataggi')).not.toBeNull();
    expect(button('Ricomincia')).not.toBeNull();
    expect(button('Per i grandi')).toBeNull();
  });
});

describe('a new start in a picture book, after an ending', () => {
  const FROM_NOTHING = 'Ricomincia da zero';
  const offered = () =>
    within(screen.getByRole('dialog', { name: 'Ricominciare?' }))
      .getAllByRole('button')
      .map((one) => one.textContent);
  async function toTheEnd(store = memoryStore()) {
    const user = await read(picture, {}, store);
    await press(user, 'Vai');
    await press(user, 'Avanti');
    return user;
  }
  async function throughTheGate(user: ReturnType<typeof userEvent.setup>) {
    await press(user, 'Per i grandi');
    await press(user, 'Sono un grande');
    // The last page has a button of the same name, outside the panel.
    const gate = screen.getByRole('dialog', { name: 'Per i grandi' });
    await user.click(within(gate).getByRole('button', { name: 'Ricomincia' }));
  }

  it('is taken at once by the child, and keeps what was found', async () => {
    const store = memoryStore();
    const user = await toTheEnd(store);

    await press(user, 'Ricomincia');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('article').textContent).toContain('Bobo');
    const memory = JSON.parse((await store.read('little')).memory as string).memory;
    expect(memory.endings).toEqual(['home']);
  });

  it('from nothing is for grown-ups, on the last page', async () => {
    const user = await toTheEnd();
    expect(button(FROM_NOTHING)).toBeNull();

    await throughTheGate(user);

    expect(offered()).toEqual(['Annulla', FROM_NOTHING, 'Ricomincia e tieni le scoperte']);
  });

  it('from nothing is for grown-ups, on the page of the book', async () => {
    const user = await toTheEnd();
    window.history.back();
    await screen.findByRole('button', { name: 'Comincia a leggere' });

    await throughTheGate(user);

    expect(offered()).toEqual(['Annulla', FROM_NOTHING, 'Ricomincia e tieni le scoperte']);
  });
});

describe('the map of a book', () => {
  const map = {
    image: { ...image, width: 800, height: 600 },
    points: [{ id: 'wood', nameKey: 'friend', x: 10, y: 10, sections: ['start'] }],
    ways: [],
  };

  it('has in a picture book only the way to close it', async () => {
    const user = await read({ ...picture, map });
    await press(user, 'Mappa');

    const panel = screen.getByRole('dialog', { name: 'Mappa' });
    expect(
      within(panel)
        .getAllByRole('button')
        .map((one) => one.textContent),
    ).toEqual(['Chiudi']);
    expect(panel.querySelector('.aside')).toBeNull();
  });

  it('has the name the book gives it', async () => {
    const user = await read(
      { ...picture, map },
      { 'ui.map.open': 'Il bosco', 'ui.map.title': 'Il bosco di Bobo' },
    );
    await press(user, 'Il bosco');

    expect(screen.getByRole('dialog', { name: 'Il bosco di Bobo' })).toBeTruthy();
    expect(
      screen.getByRole('heading', { name: 'Il bosco di Bobo' }).querySelector('[lang="it"]'),
    ).not.toBeNull();
  });

  it('has the name the book gives it, with its language, without a map of its own too', async () => {
    const user = await read({}, { 'ui.map.title': 'Il bosco di Bobo' });
    await press(user, 'Mappa');

    const title = screen.getByRole('heading', { name: 'Il bosco di Bobo' });
    expect(title.querySelector('[lang="it"]')).not.toBeNull();
  });

  it('has its tools and its legend in the others', async () => {
    const user = await read({ map });
    await press(user, 'Mappa');

    expect(button('Ingrandisci')).not.toBeNull();
    expect(screen.getByRole('dialog').querySelector('.aside')).not.toBeNull();
  });
});
