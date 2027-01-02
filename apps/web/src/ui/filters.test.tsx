/** Finding a book in the library: what each one says of itself, and the filters. */
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadCatalogue, type Catalogue } from '../books/catalogue';
import { memoryStore } from '../saves/store';
import { english, italian, modules, story } from '../testing/book';
import { App } from './App';

type About = Record<string, unknown>;

function catalogue(...books: [string, About][]): Catalogue {
  const all = books.map(([id, about]) =>
    modules(id, { ...story, ...about, id }, { it: { ...italian, title: id }, en: english }),
  );
  return loadCatalogue(
    Object.assign({}, ...all.map((folder) => folder.stories)),
    Object.assign({}, ...all.map((folder) => folder.locales)),
  );
}

const three = () =>
  catalogue(
    ['giallo', { genres: ['mystery'], audience: { minAge: 12 } }],
    ['fiaba', { genres: ['fairy-tale'], audience: { minAge: 6 }, readingMinutes: 30 }],
    [
      'viaggio',
      { genres: ['adventure', 'mystery'], audience: { minAge: 14 }, readingMinutes: 250 },
    ],
  );

function library(books: Catalogue = three(), languages = ['it-IT']) {
  const user = userEvent.setup();
  const view = render(
    <App
      catalogue={books}
      openStore={async () => memoryStore()}
      newSeed={() => 1}
      preferredLanguages={languages}
    />,
  );
  return { user, ...view };
}

const titles = () =>
  screen.queryAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
const genre = () => screen.getByRole('combobox', { name: 'Genere' });
const age = () => screen.getByRole('combobox', { name: 'Età di chi legge' });
const count = () => screen.getByTestId('shelf-count');
const options = (select: HTMLElement) =>
  within(select)
    .getAllByRole('option')
    .map((option) => option.textContent);
const entry = (title: string) =>
  screen.getByRole('heading', { name: title }).closest('li') as HTMLElement;
/** The history moves a moment after it is asked to. */
const go = (way: 'back' | 'forward') =>
  act(async () => {
    const moved = new Promise((resolve) =>
      window.addEventListener('hashchange', resolve, { once: true }),
    );
    window.history[way]();
    await moved;
  });

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '#/');
});

describe('what a book says of itself', () => {
  it('shows its genres and the age it is for, in the language of the reader', async () => {
    library();
    await screen.findByRole('heading', { name: 'fiaba' });

    const facts = within(entry('viaggio')).getByRole('list', { name: 'In breve' });

    expect(
      within(facts)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Avventura', 'Mistero', 'Da 14 anni', 'Circa 4 ore']);
  });

  it('shows nothing where a book says nothing', async () => {
    library(catalogue(['muto', {}]));
    await screen.findByRole('heading', { name: 'muto' });

    expect(screen.queryByRole('list', { name: 'In breve' })).toBeNull();
  });

  it('is shown on the page of the book too', async () => {
    window.history.replaceState(null, '', '#/book/fiaba');
    library();

    const facts = await screen.findByRole('list', { name: 'In breve' });

    expect(facts.textContent).toContain('Fiaba');
    expect(facts.textContent).toContain('Da 6 anni');
    expect(facts.textContent).toContain('Circa 30 minuti');
  });
});

describe('the filters of the library', () => {
  it('offer the genres and the ages of the books there are', async () => {
    library();
    await screen.findByRole('heading', { name: 'fiaba' });

    expect(options(genre())).toEqual(['Tutti i generi', 'Fiaba', 'Avventura', 'Mistero']);
    expect(options(age())).toEqual([
      'Tutte le età',
      'Da 6 a 8 anni',
      'Da 12 a 13 anni',
      'Da 14 a 17 anni',
    ]);
  });

  it('are not there when they could not change anything', async () => {
    library(catalogue(['solo', { genres: ['mystery'], audience: { minAge: 12 } }]));
    await screen.findByRole('heading', { name: 'solo' });

    expect(screen.queryByRole('combobox', { name: 'Genere' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Età di chi legge' })).toBeNull();
    expect(screen.queryByTestId('shelf-count')).toBeNull();
  });

  it('narrow the books, say how many are shown and follow back and forward', async () => {
    const { user } = library();
    await screen.findByRole('heading', { name: 'fiaba' });
    expect(count().textContent).toBe('3 libri');
    expect(count().getAttribute('role')).toBe('status');

    await user.selectOptions(genre(), 'Mistero');

    expect(titles()).toEqual(['giallo', 'viaggio']);
    expect(count().textContent).toBe('2 libri');
    expect(window.location.hash).toBe('#/?genre=mystery');

    await user.selectOptions(age(), 'Da 14 a 17 anni');
    expect(titles()).toEqual(['viaggio']);
    expect(count().textContent).toBe('1 libro');
    expect(window.location.hash).toBe('#/?genre=mystery&age=14');

    await go('back');
    expect(titles()).toEqual(['giallo', 'viaggio']);
    expect((genre() as HTMLSelectElement).value).toBe('mystery');

    await go('back');
    expect(titles()).toHaveLength(3);
    expect((genre() as HTMLSelectElement).value).toBe('');

    await go('forward');
    expect(titles()).toEqual(['giallo', 'viaggio']);
  });

  it('add one step to the history however far one control is moved through', async () => {
    const { user } = library();
    await screen.findByRole('heading', { name: 'fiaba' });
    const before = window.history.length;

    await user.selectOptions(genre(), 'Fiaba');
    await user.selectOptions(genre(), 'Avventura');
    await user.selectOptions(genre(), 'Mistero');

    expect(window.history.length).toBe(before + 1);
    expect(window.location.hash).toBe('#/?genre=mystery');
    await go('back');
    expect(titles()).toHaveLength(3);
  });

  it('say when nothing matches, and offer the way back to every book', async () => {
    const { user } = library();
    await screen.findByRole('heading', { name: 'fiaba' });

    await user.selectOptions(genre(), 'Fiaba');
    await user.selectOptions(age(), 'Da 12 a 13 anni');

    expect(titles()).toEqual([]);
    expect(screen.getByText('Nessun libro corrisponde a questi filtri.')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Mostra tutti i libri' }));

    expect(titles()).toHaveLength(3);
    expect(window.location.hash).toBe('#/');
    // The button is gone: the focus is not lost with it.
    expect(document.activeElement).toBe(genre());
  });

  it('are kept for the next visit, and the links back to the library carry them', async () => {
    const first = library();
    await screen.findByRole('heading', { name: 'fiaba' });
    await first.user.selectOptions(genre(), 'Mistero');
    cleanup();

    window.history.replaceState(null, '', '#/');
    library();
    await screen.findByRole('heading', { name: 'giallo' });
    expect(titles()).toEqual(['giallo', 'viaggio']);
    expect(window.location.hash).toBe('#/?genre=mystery');

    act(() => void (window.location.hash = '#/book/giallo'));
    const back = await screen.findByRole('link', { name: 'Libreria' });
    expect(back.getAttribute('href')).toBe('#/?genre=mystery');
  });

  it('are not forgotten by going to the page about the app', async () => {
    const { user } = library();
    await screen.findByRole('heading', { name: 'fiaba' });
    await user.selectOptions(genre(), 'Mistero');

    await user.click(screen.getByRole('link', { name: 'Informazioni' }));

    const back = await screen.findByRole('link', { name: 'Libreria' });
    expect(back.getAttribute('href')).toBe('#/?genre=mystery');
  });

  it('leave out what was kept of a book that is gone', async () => {
    window.localStorage.setItem('bivio.shelf', '#/?genre=humour&age=9');
    library();
    await screen.findByRole('heading', { name: 'fiaba' });

    expect(titles()).toHaveLength(3);
    expect((genre() as HTMLSelectElement).value).toBe('');
  });

  /** One for 14 and up, one for 17 and two for adults. */
  const older = () =>
    catalogue(
      ['quattordici', { audience: { minAge: 14 } }],
      ['diciassette', { audience: { minAge: 17 } }],
      ['adulti', { audience: { minAge: 18 } }],
      ['grandi', { audience: { minAge: 18 } }],
    );

  it('keep the books for adults apart from those for 14 to 17', async () => {
    const { user } = library(older());
    await screen.findByRole('heading', { name: 'adulti' });
    expect(options(age())).toEqual(['Tutte le età', 'Da 14 a 17 anni', 'Adulti']);

    await user.selectOptions(age(), 'Adulti');
    expect(titles().sort()).toEqual(['adulti', 'grandi']);
    expect(window.location.hash).toBe('#/?age=18');
    await user.selectOptions(age(), 'Da 14 a 17 anni');
    expect(titles().sort()).toEqual(['diciassette', 'quattordici']);
  });

  it('say of each book the age it is for, or that it is for adults', async () => {
    library(older());
    await screen.findByRole('heading', { name: 'adulti' });
    expect(entry('quattordici').textContent).toContain('Da 14 anni');
    expect(entry('diciassette').textContent).toContain('Da 17 anni');
    expect(entry('adulti').textContent).toContain('Per adulti');
    expect(entry('adulti').textContent).not.toContain('18');
  });

  it('are in English for an English reader', async () => {
    library(older(), ['en-GB']);
    await screen.findByRole('combobox', { name: 'Reader age' });

    expect(options(screen.getByRole('combobox', { name: 'Reader age' }))).toEqual([
      'All ages',
      'Ages 14 to 17',
      'Adults',
    ]);
    expect(screen.getAllByText('For adults')).toHaveLength(2);
  });
});
