/** What a long book asks of the reader's screens: chapters, pauses, days and numbers in the texts. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { memoryStore, type SaveStore } from '../saves/store';
import { catalogueOf } from '../testing/book';
import { voyage, voyageBook } from '../testing/chapters';
import { readTheQuestion } from '../testing/question';
import { App } from './App';

const STOP = 'Per oggi basta';
const GO_ON = 'Continua';
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const article = () => screen.getByRole('article');
const sheet = () => screen.getByRole('complementary', { name: 'Scheda del personaggio' });

async function open(
  book = voyageBook(),
  {
    store = memoryStore(),
    languages = ['it-IT'],
  }: { store?: SaveStore; languages?: string[] } = {},
) {
  window.history.replaceState(null, '', '#/book/voyage');
  const user = userEvent.setup();
  const view = render(
    <App
      catalogue={catalogueOf(book)}
      openStore={async () => store}
      newSeed={() => 1}
      preferredLanguages={languages}
    />,
  );
  await screen.findByRole('heading', { level: 1 });
  return { user, store, ...view };
}
/** What the closed ways ask for. */
const reasons = () => [...document.querySelectorAll('.why')].map(({ textContent }) => textContent);
type User = ReturnType<typeof userEvent.setup>;

const press = (user: User, name: string | RegExp) => user.click(button(name));
async function onThePier(user: User, answer = 'Ada') {
  await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
  if (answer) {
    await user.type(screen.getByRole('textbox'), answer);
  }
  await press(user, 'Conferma');
}
async function atThePause(user: User) {
  await onThePier(user);
  await press(user, 'Prepara la valigia');
  await press(user, /^Sali/);
  await screen.findByRole('button', { name: GO_ON });
  await readTheQuestion();
}

beforeEach(() => window.localStorage.clear());

describe('the title of a chapter', () => {
  const title = (name: string) => within(article()).queryByRole('heading', { name });

  it('stands over its first page until the reader has gone on from it', async () => {
    const { user } = await open();
    await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
    expect(title('La riva')).toBeTruthy();
    await press(user, 'Conferma');
    expect(within(article()).queryByRole('heading')).toBeNull();

    await press(user, /^Sali/);
    await readTheQuestion();
    await press(user, GO_ON);
    expect(title('L’isola')).toBeTruthy();
    await press(user, 'Cammina');
    await press(user, 'Torna al molo');
    expect(article().textContent).toContain('L’isola è buia');
    expect(title('L’isola')).toBeNull();
  });

  it('is there again when the page is loaded again', async () => {
    const { user, store, unmount } = await open();
    await atThePause(user);
    await press(user, GO_ON);
    unmount();

    const again = await open(voyageBook(), { store });
    await again.user.click(await screen.findByRole('button', { name: 'Continua a leggere' }));
    await screen.findByRole('article');
    expect(title('L’isola')).toBeTruthy();
  });
});

describe('the end of a chapter', () => {
  it('stops the reading between the two, with the focus on it', async () => {
    const { user } = await open();
    await atThePause(user);

    expect(within(article()).getByRole('heading').textContent).toBe('Fine del capitolo «La riva»');
    expect(article().textContent).toContain('La partita è salvata');
    expect(article().textContent).not.toContain('L’isola');
    expect(document.activeElement).toBe(article());
    expect(screen.queryByRole('button', { name: 'Mappa' })).toBeNull();
    fireEvent.keyDown(window, { code: 'KeyM', altKey: true });
    expect(screen.queryByRole('dialog')).toBeNull();

    await press(user, GO_ON);
    expect(article().textContent).toContain('L’isola è buia, Ada.');
    expect(document.activeElement).toBe(article());
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('says what has just happened, and nothing of what was left behind', async () => {
    const { user } = await open();
    await atThePause(user);

    const said = within(screen.getByRole('status')).getAllByRole('listitem');
    expect(said.map(({ textContent }) => textContent)).toEqual([
      'Ottieni: un cappotto',
      'Soldi: da 40 a 33',
      'Annotato: Si parla di te',
    ]);
  });

  // A region that comes up with its words already in it may not be read out.
  it.each(['text', 'picture'])(
    'says it in the region that was there before (%s)',
    async (layout) => {
      const { user } = await open(voyageBook(layout === 'picture' ? { layout } : {}));
      await onThePier(user);
      const region = screen.getByRole('status');
      await press(user, /^Sali/);
      expect(button(STOP)).toBeTruthy();
      expect(screen.getByRole('status')).toBe(region);
      expect(region.textContent).toContain('Ottieni: un cappotto');
    },
  );

  it('lets the reader leave, and come back to the first page of the next', async () => {
    const { user } = await open();
    await atThePause(user);

    await press(user, STOP);

    expect(window.location.hash).toBe('#/book/voyage');
    expect(await screen.findByText(/Capitolo in corso/)).toHaveProperty(
      'textContent',
      'Capitolo in corso: «L’isola»',
    );
    await user.click(await screen.findByRole('button', { name: 'Continua a leggere' }));
    await waitFor(() => expect(article().textContent).toContain('L’isola è buia, Ada.'));
    expect(screen.queryByRole('button', { name: STOP })).toBeNull();
  });

  it('does not stop who leaves and comes back where nothing can be kept', async () => {
    const broken: SaveStore = {
      ...memoryStore(),
      read: () => Promise.reject(new Error('no')),
      write: () => Promise.reject(new Error('no')),
    };
    const { user } = await open(voyageBook(), { store: broken });
    await atThePause(user);
    expect(article().textContent).not.toContain('salvata');

    await press(user, STOP);
    await user.click(await screen.findByRole('button', { name: 'Continua a leggere' }));
    await waitFor(() => expect(article().textContent).toContain('L’isola è buia, Ada.'));
  });

  it('does not stop who goes back and comes again where nothing can be kept', async () => {
    const no = () => Promise.reject(new Error('no'));
    const { user } = await open(voyageBook(), { store: { ...memoryStore(), read: no, write: no } });
    await atThePause(user);

    window.history.back();
    await user.click(await screen.findByRole('button', { name: 'Continua a leggere' }));
    await waitFor(() => expect(article().textContent).toContain('L’isola è buia, Ada.'));
    expect(screen.queryByRole('button', { name: STOP })).toBeNull();
  });

  it('says the game is kept only once it is', async () => {
    const store = memoryStore();
    let waiting: (() => void)[] | null = null;
    const slow: SaveStore = {
      ...store,
      write: async (...asked) => {
        await new Promise<void>((go) => (waiting ? waiting.push(go) : go()));
        return store.write(...asked);
      },
    };
    const { user } = await open(voyageBook(), { store: slow });
    await onThePier(user);
    waiting = [];
    await press(user, /^Sali/);
    // Its place is there from the start, so that nothing moves under the finger.
    const shown = () =>
      window.getComputedStyle(screen.getByText(/^La partita è salvata/)).visibility;

    expect(button(STOP)).toBeTruthy();
    expect(shown()).toBe('hidden');
    waiting.forEach((go) => go());
    await waitFor(() => expect(shown()).not.toBe('hidden'));
  });

  it('is deaf to the second tap of the one that led to it', async () => {
    const { user } = await open();
    await onThePier(user);
    await press(user, /^Sali/);

    await press(user, STOP);
    await press(user, GO_ON);

    expect(button(STOP)).toBeTruthy();
    expect(window.location.hash).toBe('#/book/voyage/read');
    button(GO_ON).focus();
    await user.keyboard('{Enter}');
    expect(article().textContent).toContain('L’isola è buia');
  });

  it('is not there where the book ends', async () => {
    const { user } = await open();
    await onThePier(user);
    await press(user, 'Torna a casa');
    expect(screen.queryByRole('button', { name: STOP })).toBeNull();
    expect(article().textContent).toContain('Dormi.');
  });

  it('is not there where the next chapter is only an ending', async () => {
    const landing = { type: 'ending', chapter: 'island', textKey: 'bed.text', ending: 'home' };
    const { quay, pier, home } = voyage.sections;
    const { user } = await open(voyageBook({ sections: { quay, pier, home, landing } }));
    await onThePier(user);
    await press(user, /^Sali/);
    expect(screen.queryByRole('button', { name: STOP })).toBeNull();
    expect(article().textContent).toContain('Dormi.');
  });

  it('is short and in large keys in a picture book, which may say it its own way', async () => {
    const pictures = { layout: 'picture' };
    const { user, unmount } = await open(voyageBook(pictures));
    await atThePause(user);
    const said = () => [...article().querySelectorAll('p')].map(({ textContent }) => textContent);
    expect(said()).toEqual(['Il capitolo è finito.', 'La storia continua.']);
    expect(within(article()).queryByRole('heading')).toBeNull();
    expect([...document.querySelectorAll('.fork .way')].map((way) => way.textContent)).toEqual([
      GO_ON,
      STOP,
    ]);
    unmount();

    const own = {
      'ui.chapter.end': 'Il gufo chiude il libro.',
      'ui.chapter.goOn': 'Ancora!',
      'ui.chapter.stop': 'Buonanotte',
    };
    const second = await open(voyageBook(pictures, own));
    await onThePier(second.user);
    await press(second.user, /^Sali/);
    expect(said()).toEqual(['Il gufo chiude il libro.']);
    expect(button('Ancora!')).toBeTruthy();
    expect(button('Buonanotte')).toBeTruthy();
  });
});

describe('the saves of a book in chapters', () => {
  it('say the chapter each one is in', async () => {
    const { user } = await open();
    await atThePause(user);
    await press(user, GO_ON);
    await press(user, 'Salvataggi');
    await user.type(screen.getByRole('textbox', { name: 'Nome del salvataggio' }), 'Sbarco');
    await press(user, 'Salva');

    const load = await screen.findByRole('button', { name: 'Carica “Sbarco”' });
    expect(load.closest('li')?.textContent).toContain('L’isola · Luogo 3');
  });
});

describe('the days of a book', () => {
  const clock = () => document.querySelector('.clock')?.textContent;
  const calendar = (more: Record<string, unknown>) => ({
    calendar: { slots: voyage.calendar.slots, ...more },
  });

  it('are called by their names, which begin again after the last', async () => {
    const { user } = await open();
    await onThePier(user);
    expect(clock()).toBe('Lunedì, mattina');

    await press(user, 'Prepara la valigia');
    expect(clock()).toBe('Lunedì, sera');
    expect(screen.getByRole('status').textContent).toContain('Ora: Lunedì, sera');
  });

  it('are asked for by their names, with the number when a name is not enough', async () => {
    const { user, unmount } = await open();
    await onThePier(user);
    expect(reasons()).toEqual(['Serve: a partire da Martedì']);
    unmount();

    const far = structuredClone(voyage);
    (far.sections.pier.choices[2] as Record<string, unknown>).when = { type: 'day', atLeast: 4 };
    const second = await open(voyageBook({ sections: far.sections }));
    await onThePier(second.user);
    expect(reasons()).toEqual(['Serve: a partire da Martedì (giorno 4)']);
  });

  it('are shown by their date, in the language of the book', async () => {
    const { user } = await open(voyageBook(calendar({ startDate: '1912-10-12' })), {
      languages: ['en-GB'],
    });
    await user.click(await screen.findByRole('button', { name: 'Start reading' }));
    await press(user, 'Confirm');
    expect(clock()).toBe('sabato 12 ottobre, mattina');
    expect(document.querySelector('.clock [lang]')?.getAttribute('lang')).toBe('it');
  });

  it('have both a name and a date', async () => {
    const named = calendar({ startDate: '2024-02-28', dayNames: ['day.mon', 'day.tue'] });
    const { user } = await open(voyageBook(named));
    await onThePier(user);
    await press(user, 'Prepara la valigia');
    expect(clock()).toBe('Lunedì, 1 marzo, sera');
  });

  it('are numbered when the book says nothing of them', async () => {
    const { user } = await open(voyageBook(calendar({})));
    await onThePier(user);
    expect(clock()).toBe('Giorno 1, mattina');
  });
});

describe('the numbers and the name in the texts', () => {
  it('follow the game, on the page and in the ways', async () => {
    const { user } = await open();
    await onThePier(user);
    expect(article().textContent).toContain('Il traghetto aspetta, Ada. Hai 40 lire.');
    expect(button('Sali, per 7 delle tue 40 lire')).toBeTruthy();
  });

  it('do without a name when none is given', async () => {
    const { user } = await open();
    await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
    expect(screen.getByRole('textbox')).toHaveProperty('value', '');
    expect(screen.getByText('Se preferisci, puoi lasciarla vuota.')).toBeTruthy();
    await press(user, 'Conferma');
    expect(article().textContent).toContain('Il traghetto aspetta, straniero.');
  });

  it('leave out of the sheet a maximum that says nothing', async () => {
    const { user } = await open();
    await onThePier(user);
    expect(sheet().textContent).toContain('Soldi40Calore5 su 5');
  });
});

describe('a way that is not there yet', () => {
  it('is not seen, nor counted on the map, until its time; then it is seen closed', async () => {
    const { user } = await open();
    await onThePier(user);
    expect(screen.queryByText('Prendi il treno')).toBeNull();
    await press(user, 'Mappa');
    const here = () =>
      within(screen.getByRole('dialog', { name: 'Mappa' }))
        .getAllByRole('listitem')
        .find((place) => place.getAttribute('aria-current') === 'location')?.textContent;
    await waitFor(() => expect(here()).toContain('4 vie non prese'));
    await press(user, 'Chiudi');

    await press(user, 'Prepara la valigia');
    expect(screen.getByText('Prendi il treno')).toBeTruthy();
    expect(reasons()).toEqual(['Serve: Soldi almeno 100']);
  });
});
