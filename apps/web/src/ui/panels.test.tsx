/** The map, the saves, what has been found and the colours of a mood, as the reader meets them. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { loadCatalogue } from '../books/catalogue';
import { memoryStore, type SaveStore } from '../saves/store';
import { english, italian, modules, story } from '../testing/book';
import { App } from './App';
import { readTheQuestion } from '../testing/question';

const colours = (ink: string) => ({
  paper: '#ffffff',
  leaf: '#fafafa',
  ink,
  soft: '#333333',
  way: '#1d5f74',
  mark: '#7a4a06',
  rule: '#cccccc',
});

const themed = {
  ...story,
  moods: ['calm', 'grim'],
  themes: { calm: { light: colours('#111111'), dark: colours('#222222'), type: 'sans' } },
  sections: {
    ...story.sections,
    hall: { ...story.sections.hall, mood: 'calm', titleKey: 'place.hall' },
    dog: { ...story.sections.dog, mood: 'grim', titleKey: 'place.dog' },
    ledge: { ...story.sections.ledge, titleKey: 'place.ledge' },
  },
};
const places = { 'place.hall': 'L’atrio', 'place.dog': 'La cuccia', 'place.ledge': 'Il fosso' };
const found = modules('sample', themed, {
  it: { ...italian, ...places },
  en: { ...english, ...places },
});

function app(store: SaveStore = memoryStore()) {
  const user = userEvent.setup();
  window.location.hash = '#/book/sample';
  const view = render(
    <App
      catalogue={loadCatalogue(found.stories, found.locales)}
      openStore={async () => store}
      newSeed={() => 1}
      preferredLanguages={['it-IT']}
    />,
  );
  return { user, store, ...view };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const findButton = (name: string | RegExp) => screen.findByRole('button', { name });
const dialog = (name: string | RegExp) => screen.getByRole('dialog', { name });

async function inTheHall(store?: SaveStore) {
  const started = app(store);
  await started.user.click(await findButton('Comincia a leggere'));
  await started.user.type(screen.getByRole('textbox', { name: 'La tua risposta' }), 'Ada');
  await started.user.click(button('Conferma'));
  return started;
}

describe('the map', () => {
  const list = () => within(dialog('Mappa')).getByRole('list', { name: 'Questa partita' });

  it('opens from the reader with the places seen, and nothing of the others', async () => {
    const { user } = await inTheHall();

    await user.click(button('Mappa'));

    const places = await waitFor(() => within(list()).getAllByRole('listitem'));
    expect(places.map((place) => place.textContent)).toEqual([
      'Luogo 1',
      expect.stringContaining('L’atrio'),
    ]);
    expect(places[1]?.getAttribute('aria-current')).toBe('location');
    expect(places[1]?.textContent).toContain('sei qui');
    expect(places[1]?.textContent).toMatch(/\d+ vie non prese/);
    // Not their names, not their ids, in no element and no attribute.
    for (const unseen of ['La cuccia', 'Il fosso', 'dog', 'ledge', 'hunch', 'Perso']) {
      expect(document.body.innerHTML).not.toContain(unseen);
    }
  });

  it('closes with Escape or its button and gives the focus back', async () => {
    const { user } = await inTheHall();
    const opener = button('Mappa');
    await user.click(opener);
    await waitFor(() => dialog('Mappa'));

    fireEvent(dialog('Mappa'), new Event('cancel', { cancelable: true }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    await user.click(opener);
    await user.click(await findButton('Chiudi'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('opens and closes with Alt and M', async () => {
    const { user } = await inTheHall();
    const where = document.activeElement;

    await user.keyboard('{Alt>}[KeyM]{/Alt}');
    await waitFor(() => dialog('Mappa'));
    await user.keyboard('{Alt>}[KeyM]{/Alt}');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(where);
    // AltGr, which types a character on many keyboards, does not.
    await user.keyboard('{Control>}{Alt>}[KeyM]{/Alt}{/Control}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is not opened by Alt and M over another panel or a question', async () => {
    const { user } = await inTheHall();
    const shortcut = () => user.keyboard('{Alt>}[KeyM]{/Alt}');
    const maps = () => screen.queryAllByRole('dialog', { name: 'Mappa' });

    await user.click(button('Salvataggi'));
    await shortcut();
    expect(maps()).toHaveLength(0);
    await user.click(button('Chiudi'));

    await user.click(button('Ricomincia'));
    await shortcut();
    expect(maps()).toHaveLength(0);
    await readTheQuestion();
    await user.click(button('Continua a leggere'));

    await shortcut();
    expect(maps()).toHaveLength(1);
  });

  it('can be read as a list, and centred on where the reader is', async () => {
    const { user } = await inTheHall();
    await user.click(button('Mappa'));

    const drawing = await waitFor(() => screen.getByRole('group', { name: 'Disegno della mappa' }));
    expect(list().closest('.visually-hidden')).not.toBeNull();
    expect(within(drawing).queryAllByRole('listitem')).toEqual([]);
    await user.click(button('Centra su di me'));
    await user.click(button('Elenco'));

    expect(screen.queryByRole('group', { name: 'Disegno della mappa' })).toBeNull();
    expect(list().closest('.visually-hidden')).toBeNull();
  });
});

describe('the saves', () => {
  const panel = () => dialog('Salvataggi');
  const saves = () => within(panel()).getAllByRole('listitem');
  const name = () => within(panel()).getByRole('textbox', { name: 'Nome del salvataggio' });

  async function save(user: ReturnType<typeof userEvent.setup>, called: string) {
    await user.clear(name());
    await user.type(name(), called);
    await user.click(within(panel()).getByRole('button', { name: 'Salva' }));
  }

  it('shows when the game in progress was saved', async () => {
    await inTheHall();

    expect((await screen.findByText(/^Salvata · /)).textContent).toMatch(/\d{1,2}:\d{2}/);
  });

  it('keeps the page under a name, listed with its time, place and game', async () => {
    const { user } = await inTheHall();
    await user.click(button('Salvataggi'));

    await save(user, 'Prima del cane');

    const [only] = await waitFor(saves);
    expect(only?.textContent).toContain('Prima del cane');
    expect(only?.textContent).toContain('L’atrio');
    expect(only?.textContent).toContain('Partita 1');
    expect(only?.textContent).toMatch(/\d{1,2}:\d{2}/);
  });

  it('loads a save only once confirmed', async () => {
    const { user } = await inTheHall();
    await user.click(button('Salvataggi'));
    await save(user, 'Atrio');
    await user.click(button('Chiudi'));
    await user.click(button('Prendi la lampada'));
    expect(screen.getByRole('article').textContent).toContain('La lampada fa luce.');
    await user.click(button('Salvataggi'));

    await user.click(await findButton('Carica “Atrio”'));
    await readTheQuestion();
    await user.click(within(dialog('Caricare “Atrio”?')).getByRole('button', { name: 'Annulla' }));
    expect(panel()).toBeDefined();
    await user.click(button('Carica “Atrio”'));
    await readTheQuestion();
    await user.click(within(dialog('Caricare “Atrio”?')).getByRole('button', { name: 'Carica' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('article').textContent).not.toContain('La lampada fa luce.');
    expect(document.activeElement).toBe(screen.getByRole('article'));
  });

  it.each([
    [
      'was made by a newer version',
      (saved: { saveVersion: number; state: { sectionId: string } }) => ({
        ...saved,
        saveVersion: 99,
      }),
      'è di una versione più recente',
    ],
    [
      'no longer fits the book',
      (saved: { saveVersion: number; state: { sectionId: string } }) => ({
        ...saved,
        state: { ...saved.state, sectionId: 'gone' },
      }),
      'qui non si può aprire',
    ],
    ['is damaged', () => 'not a game', 'qui non si può aprire'],
  ])('asks before loading over a game that %s', async (_what, spoil, said) => {
    const { user, unmount, store } = await inTheHall();
    await user.click(button('Salvataggi'));
    await save(user, 'Atrio');
    await waitFor(saves);
    unmount();
    const { game } = await store.read('sample');
    const spoilt = JSON.stringify(spoil(JSON.parse(game as string)));
    await store.write('sample', { game: spoilt });
    const again = app(store);
    await again.user.click(await findButton('Salvataggi'));

    await again.user.click(await findButton('Carica “Atrio”'));

    const question = dialog('Caricare “Atrio”?');
    expect(question.textContent).toContain(said);
    expect(question.textContent).toContain('andrà persa');
    await readTheQuestion();
    await again.user.click(within(question).getByRole('button', { name: 'Annulla' }));
    expect((await store.read('sample')).game).toBe(spoilt);
    await again.user.click(button('Carica “Atrio”'));
    await readTheQuestion();
    await again.user.click(
      within(dialog('Caricare “Atrio”?')).getByRole('button', { name: 'Carica' }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await store.read('sample')).game).not.toBe(spoilt);
  });

  it('offers to replace the namesake however the name is spaced', async () => {
    const { user } = await inTheHall();
    await user.click(button('Salvataggi'));
    await save(user, 'Prima della');
    await waitFor(saves);

    await save(user, 'prima    della ');

    await readTheQuestion();
    await user.click(
      within(await waitFor(() => dialog('Sostituire “Prima della”?'))).getByRole('button', {
        name: 'Sostituisci',
      }),
    );
    await waitFor(() => expect(button('Carica “prima della”')).toBeDefined());
    expect(saves()).toHaveLength(1);
  });

  it('asks before replacing a save of the same name, and before deleting one', async () => {
    const { user } = await inTheHall();
    await user.click(button('Salvataggi'));
    await save(user, 'Uno');
    await waitFor(saves);
    await save(user, 'uno');

    await readTheQuestion();
    await user.click(
      within(await waitFor(() => dialog('Sostituire “Uno”?'))).getByRole('button', {
        name: 'Sostituisci',
      }),
    );
    await waitFor(() => expect(saves()).toHaveLength(1));

    await user.click(await findButton('Elimina “uno”'));
    await readTheQuestion();
    await user.click(within(dialog('Eliminare “uno”?')).getByRole('button', { name: 'Elimina' }));

    expect(await within(panel()).findByText('Nessun salvataggio.')).toBeDefined();
  });

  it('renames a save', async () => {
    const { user } = await inTheHall();
    await user.click(button('Salvataggi'));
    await save(user, 'Vecchio');

    await user.click(await findButton('Rinomina “Vecchio”'));
    const field = within(panel()).getByRole('textbox', { name: 'Nuovo nome' });
    await user.clear(field);
    await user.type(field, 'Nuovo{Enter}');

    expect(await findButton('Carica “Nuovo”')).toBeDefined();
  });

  it('close when the reader goes back to the page of the book', async () => {
    const { user } = await inTheHall();
    await user.click(button('Salvataggi'));
    await waitFor(panel);

    // As the back button of the browser does.
    window.location.hash = '#/book/sample';

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await findButton('Continua a leggere')).toBeDefined();
  });

  it('are offered from the page of the book too', async () => {
    const { user, unmount, store } = await inTheHall();
    await user.click(button('Salvataggi'));
    await save(user, 'Atrio');
    await waitFor(saves);
    unmount();

    const again = app(store);
    await again.user.click(await findButton('Salvataggi'));

    expect(saves()).toHaveLength(1);
  });

  it('say clearly that nothing can be kept, where nothing can', async () => {
    const refusing: SaveStore = {
      read: () => Promise.reject(new Error('blocked')),
      write: () => Promise.reject(new Error('blocked')),
    };
    const { user } = await inTheHall(refusing);

    expect(screen.getByText(/^Non salvata/).textContent).toContain('non permette');
    await user.click(button('Salvataggi'));

    expect(panel().textContent).toContain('non si possono fare salvataggi');
    expect(within(panel()).queryByRole('textbox')).toBeNull();
  });
});

describe('what has been found', () => {
  const view = () => screen.getByRole('region', { name: 'Che cosa hai trovato' });

  it('is not spoken of before the first game', async () => {
    app();

    await findButton('Comincia a leggere');

    expect(screen.queryByRole('region', { name: 'Che cosa hai trovato' })).toBeNull();
  });

  it('is told on the page of the book, and forgotten only once confirmed', async () => {
    const { user, unmount, store } = await inTheHall();
    await user.click(button('Scendi nel pozzo'));
    await screen.findByText(/Ti sei perso/);
    unmount();
    const again = app(store);
    await findButton('Comincia a leggere');

    expect(view().textContent).toContain('Perso');
    expect(view().textContent).toContain('Il pozzo');
    expect(view().textContent).toMatch(/Esplorato: \d+%/);
    expect(view().textContent).not.toContain('A casa');

    await again.user.click(button('Dimentica tutto'));
    await again.user.click(
      within(dialog('Dimenticare quello che hai trovato?')).getByRole('button', {
        name: 'Annulla',
      }),
    );
    expect(view().textContent).toContain('Perso');
    await again.user.click(button('Dimentica tutto'));
    await readTheQuestion();
    await again.user.click(
      within(dialog('Dimenticare quello che hai trovato?')).getByRole('button', {
        name: 'Dimentica',
      }),
    );

    await waitFor(() => expect(view().textContent).not.toContain('Perso'));
    expect(view().textContent).not.toContain('Il pozzo');
  });
});

describe('the colours of a mood', () => {
  const root = () => document.documentElement;

  it('are those of the story while its mood lasts', async () => {
    const { user } = await inTheHall();

    await waitFor(() => expect(root().getAttribute('data-mood-theme')).toBe('calm'));
    expect(root().style.getPropertyValue('--light-ink')).toBe('#111111');
    expect(root().style.getPropertyValue('--dark-ink')).toBe('#222222');
    expect(root().getAttribute('data-type')).toBe('sans');

    // A mood with no theme looks as usual, and so does the rest of the app.
    await user.click(button('Affronta il cane'));

    expect(root().getAttribute('data-mood-theme')).toBeNull();
    expect(root().style.getPropertyValue('--light-ink')).toBe('');
    expect(root().getAttribute('data-type')).toBeNull();
  });

  it('leave with the reader', async () => {
    const { user } = await inTheHall();

    await user.click(screen.getByRole('link', { name: /Libreria/ }));

    await waitFor(() => expect(root().getAttribute('data-mood-theme')).toBeNull());
  });
});

describe('the line that says when the game was saved', () => {
  it('is there, empty, before anything has been saved', async () => {
    // A store whose writes never end.
    const kept = memoryStore();
    const slow: SaveStore = { read: kept.read, write: () => new Promise<void>(() => undefined) };
    const { user } = app(slow);
    await user.click(await findButton('Comincia a leggere'));

    const line = document.querySelector('.save-status');

    expect(line).not.toBeNull();
    expect(line?.textContent).toBe('');
  });
});
