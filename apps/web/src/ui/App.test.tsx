import { emptyMemory, serializeMemory, type GameState } from '@bivio/engine';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { loadCatalogue, type Catalogue } from '../books/catalogue';
import { languageName } from '../i18n';
import { GameController } from '../game/controller';
import { memoryStore, type SaveStore } from '../saves/store';
import { english, italian, modules, sampleBook, story } from '../testing/book';
import { App } from './App';
import { readTheQuestion } from '../testing/question';

function catalogue(...extra: ReturnType<typeof modules>[]): Catalogue {
  const all = [modules('sample', story, { it: italian, en: english }), ...extra];
  return loadCatalogue(
    Object.assign({}, ...all.map((folder) => folder.stories)),
    Object.assign({}, ...all.map((folder) => folder.locales)),
  );
}

interface Options {
  store?: SaveStore;
  books?: Catalogue;
  languages?: string[];
  seed?: number;
}

function app({ store = memoryStore(), books, languages = ['it-IT'], seed = 1 }: Options = {}) {
  const user = userEvent.setup();
  const view = render(
    <App
      catalogue={books ?? catalogue()}
      openStore={async () => store}
      newSeed={() => seed}
      preferredLanguages={languages}
    />,
  );
  return { user, store, ...view };
}

/** Opens the list of languages and takes one. */
async function chooseLanguage(user: ReturnType<typeof userEvent.setup>, code: string) {
  await user.click(screen.getByRole('combobox'));
  await user.click(screen.getByRole('option', { name: languageName(code) }));
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const findButton = (name: string | RegExp) => screen.findByRole('button', { name });
const choices = () => screen.getByRole('navigation', { name: 'Che cosa puoi fare' });
const page = () => screen.getByRole('article');
const report = () => screen.getByRole('status');
const sheet = () => screen.getByRole('complementary', { name: 'Scheda del personaggio' });

/** A paragraph by its whole text, also when parts of it are marked as words of the book. */
const line = (content: string) =>
  screen.getByText((_, element) => element?.tagName === 'P' && element.textContent === content);

/** Opens the sample book and gives the reader a name. */
async function inTheHall(options?: Options) {
  const started = app(options);
  window.location.hash = '#/book/sample';
  await started.user.click(await findButton('Comincia a leggere'));
  await started.user.type(screen.getByRole('textbox', { name: 'La tua risposta' }), 'Ada');
  await started.user.click(button('Conferma'));
  return started;
}

describe('the library', () => {
  it('lists every book with its description and languages', async () => {
    const second = modules('second', { ...story, id: 'second' }, { it: italian });
    app({ books: catalogue(second) });

    const list = await screen.findByRole('list');
    const books = within(list).getAllByRole('listitem');

    expect(books).toHaveLength(2);
    expect(books[0]?.textContent).toContain('Il libro di prova');
    expect(books[0]?.textContent).toContain('Una casa, un cane, un pozzo.');
    expect(books[0]?.textContent).toContain('Italiano');
    expect(books[0]?.textContent).toContain('English');
    expect(screen.getAllByRole('link', { name: /Leggi/ })[1]?.getAttribute('href')).toBe(
      '#/book/second',
    );
  });

  it('says which folder could not be opened', async () => {
    app({ books: catalogue(modules('torn', { id: 'x' }, { it: italian })) });

    expect((await screen.findByText(/non si è potuto aprire/)).textContent).toContain('torn');
  });

  it('offers to continue a book with a game in progress', async () => {
    const { store, unmount } = await inTheHall();
    unmount();
    window.location.hash = '';

    app({ store });

    expect(await screen.findByRole('link', { name: /Continua a leggere/ })).toBeTruthy();
  });

  it('does not offer to continue a game that has ended', async () => {
    const { user, store, unmount } = await inTheHall();
    await user.click(button('Esci'));
    unmount();
    window.location.hash = '';

    app({ store });

    await screen.findByRole('list');
    await act(() => new Promise((resolve) => setTimeout(resolve)));
    expect(screen.queryByRole('link', { name: /Continua a leggere/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Leggi/ })).toBeTruthy();
  });

  it.each(['%E0%A4%A', '%', 'a%2'])('says there is no book at a broken address: %s', async (id) => {
    window.location.hash = `#/book/${id}`;
    app();

    expect(await screen.findByText('Questo libro non c’è.')).toBeTruthy();
  });

  it('says when an address names no book', async () => {
    window.location.hash = '#/book/nowhere';
    app();

    expect(await screen.findByText('Questo libro non c’è.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Libreria' })).toBeTruthy();
  });
});

describe('reading', () => {
  it('asks for a name, then shows the page with it and what can be done', async () => {
    await inTheHall();

    expect(page().textContent).toContain('Ciao Ada, sei nell’atrio.');
    expect(within(choices()).getByRole('button', { name: 'Prendi la lampada' })).toBeTruthy();
    expect(line('Giorno 1, Giorno')).toBeTruthy();
  });

  it('asks again when the answer is blank', async () => {
    const { user } = app();
    window.location.hash = '#/book/sample';
    await user.click(await findButton('Comincia a leggere'));
    await user.type(screen.getByRole('textbox'), '   ');
    await user.click(button('Conferma'));

    expect(screen.getByRole('alert').textContent).toContain('12');
  });

  it('shows why a way is closed, without giving away what is hidden', async () => {
    await inTheHall();
    const list = choices();

    expect(within(list).queryByRole('button', { name: 'Sfonda la porta' })).toBeNull();
    expect(list.textContent).toContain('Sfonda la porta');
    expect(list.textContent).toContain('Serve: Salute almeno 9');
    expect(list.textContent).toContain('Non sai che cosa gridare.');
    expect(list.textContent).toContain('Trova la chiave');
    expect(list.textContent).not.toContain('Fortuna');
  });

  it('builds the sheet from what the reader may see', async () => {
    const { user } = await inTheHall();
    await user.click(button('Prendi la lampada'));

    const text = sheet().textContent;

    expect(text).toContain('Salute5 su 10');
    expect(text).toContain('Destrezza7');
    expect(text).toContain('Lampada');
    expect(text).toContain('Moneta × 3');
    expect(text).toContain('Sei stato avvisato');
    expect(document.body.textContent).not.toContain('Fortuna');
    expect(document.body.textContent).not.toContain('quiet');
  });

  it('opens and closes the sheet with a button', async () => {
    const { user } = await inTheHall();
    const toggle = button('Scheda del personaggio');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    await user.click(toggle);

    expect(button('Chiudi la scheda').getAttribute('aria-expanded')).toBe('true');
  });

  it('says what an action changed, also on the same page, and moves to the page', async () => {
    const { user } = await inTheHall();

    await user.click(button('Prendi la lampada'));

    expect(report().textContent).toContain('Ottieni: Lampada');
    expect(report().textContent).toContain('Salute: da 6 a 5');
    expect(page().textContent).toContain('La lampada fa luce.');
    expect(document.activeElement).toBe(page());

    await user.click(button('Canticchia'));
    expect(report().textContent).toContain('Sei ancora qui.');
    await user.click(button('Aspetta'));
    expect(report().textContent).toContain('Ora è il giorno 1, Notte');
  });

  it('rolls the dice and tells the result', async () => {
    const { user } = await inTheHall();
    await user.click(button('Salta il fosso'));

    await user.click(button('Tira i dadi'));

    expect(report().textContent).toMatch(/Dadi: \d \+ \d/);
    expect(report().textContent).toMatch(/serviva 7 o meno/);
    expect(report().textContent).toMatch(/Ce la fai\.|Non ce la fai\./);
  });

  it('keeps a hidden ability out of the result of a roll', async () => {
    const { user } = await inTheHall();
    await user.click(button('Tira a indovinare'));

    await user.click(button('Tira i dadi'));

    expect(report().textContent).toMatch(/Dadi: \d/);
    expect(report().textContent).not.toMatch(/Totale|serviva|Fortuna/);
  });

  it('fights round by round, or lets the reader flee', async () => {
    const { user } = await inTheHall();
    await user.click(button('Affronta il cane'));
    expect(line('Il cane: restano 4 su 4')).toBeTruthy();
    expect(line('Salute: 6')).toBeTruthy();

    await user.click(button('Combatti un assalto'));

    expect(report().textContent).toMatch(/Tu: \d \+ \d, totale \d+/);
    expect(report().textContent).toMatch(/Il cane: \d \+ \d, totale \d+/);
    expect(report().textContent).toMatch(/Vai a segno\.|Ti colpisce\.|Nessuno dei due passa\./);

    await user.click(button('Fuggi'));
    expect(page().textContent).toContain('Ciao Ada');
  });

  it('names the ending reached and starts again from it', async () => {
    const { user } = await inTheHall();
    await user.click(button('Esci'));

    expect(line('Hai raggiunto il finale «A casa».')).toBeTruthy();
    await user.click(button('Ricomincia'));
    await readTheQuestion();
    await user.click(button('Ricomincia e tieni le scoperte'));

    expect(screen.getByRole('textbox')).toBeTruthy();
  });

  it('asks before giving up a game in progress', async () => {
    const { user } = await inTheHall();

    await user.click(button('Ricomincia'));
    const dialog = screen.getByRole('dialog', { name: 'Ricominciare?' });
    await readTheQuestion();
    await user.click(within(dialog).getByRole('button', { name: 'Continua a leggere' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(page().textContent).toContain('Ciao Ada');

    await user.click(button('Ricomincia'));
    await readTheQuestion();
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Ricomincia e tieni le scoperte',
      }),
    );
    expect(screen.getByRole('textbox')).toBeTruthy();
  });

  it('goes on after a threshold has interrupted', async () => {
    const tired = {
      ...story,
      id: 'tired',
      stats: {
        ...story.stats,
        health: { ...story.stats.health, initial: 1, triggers: [{ atMost: 0, to: 'lost' }] },
      },
    };
    const books = catalogue(modules('tired', tired, { it: italian }));
    const { user } = app({ books });
    window.location.hash = '#/book/tired';
    await user.click(await findButton('Comincia a leggere'));
    await user.type(screen.getByRole('textbox'), 'Ada');
    await user.click(button('Conferma'));
    await user.click(button('Prendi la lampada'));

    await user.click(button('Prosegui'));

    expect(page().textContent).toContain('Ti sei perso.');
  });
});

describe('what is read aloud', () => {
  it('says again that an action had no effect, every time', async () => {
    const { user } = await inTheHall();
    await user.click(button('Canticchia'));
    const added: string[] = [];
    const watch = new MutationObserver((changes) =>
      changes.forEach((change) =>
        change.addedNodes.forEach((node) => added.push(node.textContent ?? '')),
      ),
    );
    watch.observe(report(), { childList: true, subtree: true });

    await user.click(button('Canticchia'));
    await Promise.resolve();

    expect(added.join()).toContain('Sei ancora qui.');
    watch.disconnect();
  });

  it('includes what is left of the enemy after each round', async () => {
    const { user } = await inTheHall();
    await user.click(button('Affronta il cane'));

    await user.click(button('Combatti un assalto'));

    expect(report().textContent).toMatch(/Il cane: restano [1-4] su 4/);
  });
});

describe('where the focus goes', () => {
  const heading = (name: string) => screen.getByRole('heading', { level: 1, name });

  it('is left alone when the app is first opened', async () => {
    window.location.hash = '#/book/sample';
    app();
    await findButton('Comincia a leggere');

    expect(document.activeElement).toBe(document.body);
  });

  it('goes to the title of a book opened from the library, and back', async () => {
    const { user } = app();
    await screen.findByRole('list');

    act(() => void (window.location.hash = '#/book/sample'));
    await findButton('Comincia a leggere');
    expect(document.activeElement).toBe(heading('Il libro di prova'));

    await user.click(screen.getByRole('link', { name: 'Libreria' }));
    act(() => void (window.location.hash = '#/'));
    await screen.findByRole('list');
    expect(document.activeElement).toBe(heading('Scegli un libro'));
  });

  it('goes to the title of the book once a damaged memory has been forgotten', async () => {
    const store = memoryStore();
    await store.write('sample', { memory: '{' });
    window.location.hash = '#/book/sample';
    const { user } = app({ store });
    await screen.findByRole('alert');

    await user.click(button('Dimentica le partite precedenti e prosegui'));
    await findButton('Comincia a leggere');

    expect(document.activeElement).toBe(heading('Il libro di prova'));
  });
});

describe('languages', () => {
  it('start from the preference of the browser', async () => {
    app({ languages: ['en-GB'] });

    expect(await screen.findByRole('heading', { name: 'Choose a book' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('en');
  });

  it('can be switched while reading, for the interface and the story, and are remembered', async () => {
    const { user, store, unmount } = await inTheHall();

    await chooseLanguage(user, 'en');

    expect(page().textContent).toContain('Hello Ada, you are in the hall.');
    expect(screen.getByRole('button', { name: 'Character sheet' })).toBeTruthy();
    expect(document.documentElement.lang).toBe('en');

    unmount();
    app({ store });
    expect((await screen.findByRole('article')).textContent).toContain('Hello Ada');
  });

  it('fall back to the base language of a book that lacks the chosen one', async () => {
    const french = modules('french', { ...story, id: 'french' }, { it: italian, qaa: italian });
    const { user } = app({ books: catalogue(french) });
    window.location.hash = '#/book/sample';
    await user.click(await findButton('Comincia a leggere'));
    window.location.hash = '#/book/french';
    await screen.findByRole('combobox');

    await chooseLanguage(user, 'qaa');
    window.location.hash = '#/book/sample/read';

    // The interface does not have the language and shows English; the book shows its own Italian.
    expect((await screen.findByRole('article')).textContent).toContain('Come ti chiami?');
    expect(screen.getByRole('article').getAttribute('lang')).toBe('it');
    expect(screen.getByRole('textbox', { name: 'Your answer' })).toBeTruthy();
  });
});

describe('a language that is not one', () => {
  it('in a book is left out, and the library says which file', async () => {
    const odd = modules('odd', { ...story, id: 'odd' }, { it: italian, pt_BR: english });
    app({ books: catalogue(odd) });

    expect((await screen.findByText(/pt_BR/)).textContent).toContain('odd/locales/pt_BR.json');
    expect(screen.getByRole('combobox', { name: 'Lingua' }).textContent).not.toContain('pt_BR');
  });

  it.each(['pt_BR', 'not a tag', ''])('saved as the preference is ignored: "%s"', async (saved) => {
    localStorage.setItem('bivio.language', saved);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await inTheHall();

    expect(page().textContent).toContain('Ciao Ada');
    expect(warn).toHaveBeenCalled();
    expect(localStorage.getItem('bivio.language')).toBeNull();
  });
});

describe('the document', () => {
  it('is written the way of the language of the interface', async () => {
    document.documentElement.dir = 'rtl';
    app();

    await screen.findByRole('list');

    expect(document.documentElement.dir).toBe('ltr');
  });
});

describe('a hidden health', () => {
  it('is not shown during a fight, nor in what the fight changed', async () => {
    const secret = {
      ...story,
      id: 'secret',
      stats: { ...story.stats, health: { ...story.stats.health, hidden: true } },
    };
    const books = catalogue(modules('secret', secret, { it: italian }));
    const { user } = app({ books });
    window.location.hash = '#/book/secret';
    await user.click(await findButton('Comincia a leggere'));
    await user.type(screen.getByRole('textbox'), 'Ada');
    await user.click(button('Conferma'));
    await user.click(button('Affronta il cane'));

    for (let round = 0; round < 3; round += 1) {
      await user.click(button('Combatti un assalto'));
      expect(document.querySelector('main')?.textContent).not.toContain('Salute');
    }
  });
});

describe('saved games', () => {
  it('move the focus to the page at the first action after a reload', async () => {
    const { store, unmount } = await inTheHall();
    unmount();
    const reopened = app({ store });
    await screen.findByRole('article');
    expect(document.activeElement).toBe(document.body);

    await reopened.user.click(button('Salta il fosso'));

    expect(document.activeElement).toBe(page());
  });

  it('are resumed on the same page after a reload', async () => {
    const { user, store, unmount } = await inTheHall();
    await user.click(button('Prendi la lampada'));
    unmount();

    app({ store });

    expect((await screen.findByRole('article')).textContent).toContain('La lampada fa luce.');
    expect(sheet().textContent).toContain('Salute5 su 10');
    expect(report().textContent).toBe('');
  });

  it('that are damaged are explained, and replaced only if the reader confirms', async () => {
    const store = memoryStore();
    await store.write('sample', { game: '{' });
    window.location.hash = '#/book/sample';
    const { user } = app({ store });

    expect((await screen.findByRole('alert')).textContent).toContain('danneggiata');
    await user.click(button('Comincia una nuova partita'));
    const keep = { name: 'Continua a leggere' };
    await readTheQuestion();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', keep));
    expect((await store.read('sample')).game).toBe('{');

    await user.click(button('Comincia una nuova partita'));
    await readTheQuestion();
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Ricomincia' }),
    );
    expect(screen.getByRole('textbox')).toBeTruthy();
  });

  it('with a damaged memory wait for the reader to give it up', async () => {
    const store = memoryStore();
    await store.write('sample', { memory: '{' });
    window.location.hash = '#/book/sample';
    const { user } = app({ store });

    expect((await screen.findByRole('alert')).textContent).toContain('danneggiato');
    expect(screen.queryByRole('button', { name: 'Comincia a leggere' })).toBeNull();
    await user.click(button('Dimentica le partite precedenti e prosegui'));

    expect(await findButton('Comincia a leggere')).toBeTruthy();
  });

  it('open a way learnt in an earlier game', async () => {
    const store = memoryStore();
    const memory = { ...emptyMemory('sample'), secrets: ['well'] };
    await store.write('sample', { memory: serializeMemory(memory) });

    await inTheHall({ store });

    expect(button('Chiama nel pozzo')).toBeTruthy();
  });

  it('changed in another window are not overwritten: the reader can load them', async () => {
    const { user, store } = await inTheHall();
    const elsewhere = new GameController(sampleBook(), store, () => 1);
    await elsewhere.open();
    elsewhere.act(elsewhere.snapshot().state as GameState, { type: 'choose', choice: 'leave' });
    await elsewhere.settled();

    await user.click(button('Aspetta'));

    expect((await screen.findByRole('alert')).textContent).toContain('un’altra scheda');
    expect(screen.queryByRole('navigation')).toBeNull();
    const load = button('Carica la partita salvata');
    expect(document.activeElement).toBe(load);

    await user.click(load);

    expect(await screen.findByRole('article')).toBeTruthy();
    expect(line('Hai raggiunto il finale «A casa».')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.activeElement).toBe(page());
  });

  it('that cannot be kept are mentioned', async () => {
    window.location.hash = '#/book/sample';
    render(
      <App
        catalogue={catalogue()}
        openStore={() => Promise.reject(new Error('blocked'))}
        newSeed={() => 1}
        preferredLanguages={['it']}
      />,
    );

    expect(await screen.findByText(/non vengono salvati/)).toBeTruthy();
    await act(async () => {
      (await findButton('Comincia a leggere')).click();
    });
    expect(screen.getByRole('textbox')).toBeTruthy();
  });
});
