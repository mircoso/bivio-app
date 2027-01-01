/** The page of a book, between the library and the reading, and the pictures of a book. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { loadCatalogue, type Catalogue } from '../books/catalogue';
import { memoryStore, type SaveStore } from '../saves/store';
import { illustrated, illustratedModules } from '../testing/pictures';
import { App } from './App';
import { readTheQuestion } from '../testing/question';

function catalogue(): Catalogue {
  const { stories, locales, images } = illustratedModules();
  return loadCatalogue(stories, locales, images);
}

function app({ store = memoryStore(), languages = ['it-IT'] } = {}) {
  const user = userEvent.setup();
  const view = render(
    <App
      catalogue={catalogue()}
      openStore={async () => store as SaveStore}
      newSeed={() => 1}
      preferredLanguages={languages}
    />,
  );
  return { user, store, ...view };
}

const go = (hash: string) => act(() => void (window.location.hash = hash));
const findButton = (name: string) => screen.findByRole('button', { name });
const pictures = () => screen.queryAllByRole('img');
const shownImages = () => pictures().map((img) => img.getAttribute('src'));

/** Starts a game from the introduction and gives the reader a name: the hall follows. */
async function inTheHall(store?: SaveStore) {
  window.location.hash = '#/book/sample';
  const started = app(store ? { store } : {});
  await started.user.click(await findButton('Comincia a leggere'));
  await started.user.type(await screen.findByRole('textbox', { name: 'La tua risposta' }), 'Ada');
  await started.user.click(screen.getByRole('button', { name: 'Conferma' }));
  return started;
}

describe('the library', () => {
  it('shows the cover of a book, described in the language of the book', async () => {
    app({ languages: ['en-GB'] });

    const cover = await screen.findByRole('img', { name: 'A green cover' });

    expect(cover.getAttribute('src')).toBe('/assets/img/c0ver.svg');
    expect(cover.getAttribute('lang')).toBe('en');
    expect(cover.getAttribute('width')).toBe('400');
    expect(cover.getAttribute('height')).toBe('600');
  });

  it('leads to the page of the book', async () => {
    app();

    const link = await screen.findByRole('link', { name: /Leggi/ });

    expect(link.getAttribute('href')).toBe('#/book/sample');
  });
});

describe('the page of a book', () => {
  it('shows cover, title, description and languages, and starts the reading', async () => {
    window.location.hash = '#/book/sample';
    const { user } = app();

    // The title is there while the book is still being opened: its button says it has been.
    await findButton('Comincia a leggere');
    expect(screen.getByRole('heading', { level: 1 })).toHaveProperty(
      'textContent',
      'Il libro di prova',
    );
    expect(screen.getByRole('img', { name: 'Una copertina verde' })).toBeTruthy();
    expect(screen.getByText('Una casa, un cane, un pozzo.')).toBeTruthy();
    expect(screen.getByText('Scritto in: Italiano e English')).toBeTruthy();
    expect(screen.queryByRole('article')).toBeNull();

    await user.click(await findButton('Comincia a leggere'));

    expect((await screen.findByRole('article')).textContent).toContain('Come ti chiami?');
    expect(window.location.hash).toBe('#/book/sample/read');
    expect(document.activeElement).toBe(screen.getByRole('article'));
  });

  it('offers to go on with a game in progress, from the page it was left at', async () => {
    const { user } = await inTheHall();
    await go('#/book/sample');

    await user.click(await findButton('Continua a leggere'));

    expect((await screen.findByRole('article')).textContent).toContain('Ciao Ada');
    expect(window.location.hash).toBe('#/book/sample/read');
    expect(document.activeElement).toBe(screen.getByRole('article'));
  });

  it('asks before a new game replaces the one in progress', async () => {
    const { user } = await inTheHall();
    await go('#/book/sample');
    await findButton('Continua a leggere');

    await user.click(screen.getByRole('button', { name: 'Ricomincia' }));
    const dialog = screen.getByRole('dialog');
    await readTheQuestion();
    await user.click(within(dialog).getByRole('button', { name: 'Continua a leggere' }));
    expect(window.location.hash).toBe('#/book/sample');

    await user.click(screen.getByRole('button', { name: 'Ricomincia' }));
    await readTheQuestion();
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Ricomincia e tieni le scoperte',
      }),
    );

    expect((await screen.findByRole('article')).textContent).toContain('Come ti chiami?');
  });

  it('reads again the game another window may have moved on', async () => {
    const store = memoryStore();
    await inTheHall(store);
    const read = vi.spyOn(store, 'read');

    await go('#/book/sample');
    await findButton('Continua a leggere');

    expect(read).toHaveBeenCalled();
  });

  it('asks how to start the next reading once the game has ended', async () => {
    const { user } = await inTheHall();
    await user.click(screen.getByRole('button', { name: 'Esci' }));
    await go('#/book/sample');

    expect(await findButton('Comincia a leggere')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Continua a leggere' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ricomincia' })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Comincia a leggere' }));
    await readTheQuestion();
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Ricomincia e tieni le scoperte',
      }),
    );
    expect((await screen.findByRole('article')).textContent).toContain('Come ti chiami?');
  });

  it('keeps a game that cannot be saved while the reader looks at the page of the book', async () => {
    const store: SaveStore = {
      read: () => Promise.reject(new Error('closed')),
      write: () => Promise.reject(new Error('closed')),
    };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { user } = await inTheHall(store);
    await go('#/book/sample');

    await user.click(await findButton('Continua a leggere'));

    expect((await screen.findByRole('article')).textContent).toContain('Ciao Ada');
  });

  it('is shown at the address of a reading that has not started', async () => {
    window.location.hash = '#/book/sample/read';
    app();

    expect(await findButton('Comincia a leggere')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Una copertina verde' })).toBeTruthy();
  });
});

describe('the pictures of a reading', () => {
  it('show the scene of the current section only, with its alternative text', async () => {
    const { user, container } = await inTheHall();

    expect(shownImages()).toEqual(['/assets/img/ha11.svg']);
    const scene = screen.getByRole('img', { name: 'Un atrio buio' });
    expect(scene.getAttribute('lang')).toBe('it');
    expect(scene.getAttribute('loading')).toBe('lazy');
    expect([scene.getAttribute('width'), scene.getAttribute('height')]).toEqual(['1280', '720']);
    // Nothing of the places not visited: neither their pictures nor their descriptions.
    expect(container.innerHTML).not.toContain('d0g');
    expect(container.innerHTML).not.toContain('Un cane che ringhia');

    await user.click(screen.getByRole('button', { name: 'Affronta il cane' }));

    expect(shownImages()).toEqual(['/assets/img/d0g.svg']);
    expect(screen.getByRole('img', { name: 'Un cane che ringhia' })).toBeTruthy();
    expect(container.innerHTML).not.toContain('Un atrio buio');
  });

  it('show none where the section has none', async () => {
    const { user } = await inTheHall();

    await user.click(screen.getByRole('button', { name: 'Salta il fosso' }));

    expect(screen.getByRole('article').textContent).toContain('Il fosso è largo.');
    expect(pictures()).toEqual([]);
  });

  it('leave out a picture the build has not found, and keep the book', () => {
    const { stories, locales } = illustratedModules();
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const [book] = loadCatalogue(stories, locales, {}).books;

    expect(book?.story.id).toBe(illustrated.id);
    expect(book?.images.size).toBe(0);
    expect(warned).toHaveBeenCalled();
  });
});
