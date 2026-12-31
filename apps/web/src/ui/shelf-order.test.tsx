/** The order the reader chooses for the books of the library, and its pages. */
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCatalogue, type Catalogue } from '../books/catalogue';
import { memoryStore } from '../saves/store';
import { english, italian, modules, story } from '../testing/book';
import { App } from './App';

type About = Record<string, unknown>;

function catalogue(books: [string, About][]): Catalogue {
  const all = books.map(([id, about]) =>
    modules(id, { ...story, ...about, id }, { it: { ...italian, title: id }, en: english }),
  );
  return loadCatalogue(
    Object.assign({}, ...all.map((folder) => folder.stories)),
    Object.assign({}, ...all.map((folder) => folder.locales)),
  );
}

/** Numbered from the last to the first by title, so that the two orders tell apart. */
const many = (count: number, about: (n: number) => About = () => ({})) =>
  catalogue(
    Array.from({ length: count }, (_, i) => [
      `libro-${String(i + 1).padStart(2, '0')}`,
      { order: count - i, ...about(i + 1) },
    ]),
  );

function library(books: Catalogue, languages = ['it-IT']) {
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
const sort = () => screen.getByRole('combobox', { name: 'Ordina per' });
const pager = () => screen.queryByRole('navigation', { name: 'Pagine' });
const link = (name: 'Pagina precedente' | 'Pagina successiva') =>
  screen.queryByRole('link', { name });
const list = () => screen.getByRole('list', { name: 'Libri' });
const numbers = (from: number, to: number) =>
  Array.from(
    { length: Math.abs(to - from) + 1 },
    (_, i) => `libro-${String(from + (to < from ? -i : i)).padStart(2, '0')}`,
  );
const ready = () => screen.findByRole('heading', { level: 1, name: 'Scegli un libro' });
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

describe('sorting the library', () => {
  const two = () =>
    catalogue([
      ['alfa', { order: 2, audience: { minAge: 14 } }],
      ['beta', { order: 1, audience: { minAge: 6 } }],
    ]);

  it('offers each order by name, the recommended one first', async () => {
    library(two());
    await ready();

    expect(
      within(sort())
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual([
      'Consigliati',
      'Titolo',
      'Età (dai più piccoli)',
      'Durata (dai più brevi)',
      'Più recenti',
    ]);
    expect(sort()).toHaveProperty('value', 'recommended');
    expect(titles()).toEqual(['beta', 'alfa']);
  });

  it('is not offered where there is nothing to put in order', async () => {
    library(catalogue([['alfa', {}]]));
    await ready();

    expect(screen.queryByRole('combobox', { name: 'Ordina per' })).toBeNull();
  });

  it('is kept on the device, and shown so from the first frame', async () => {
    const { user } = library(two());
    await ready();

    await user.selectOptions(sort(), 'title');

    expect(titles()).toEqual(['alfa', 'beta']);
    cleanup();
    library(two());
    await ready();
    expect(sort()).toHaveProperty('value', 'title');
    expect(titles()).toEqual(['alfa', 'beta']);
  });

  it('forgets an order it does not know', async () => {
    window.localStorage.setItem('bivio.sort', 'colour');
    library(two());
    await ready();

    expect(sort()).toHaveProperty('value', 'recommended');
  });
});

describe('the pages of the library', () => {
  it('have no pager when the books fit in one', async () => {
    library(many(12));
    await ready();

    expect(titles()).toHaveLength(12);
    expect(pager()).toBeNull();
  });

  it('are twelve books each, with where the reader is and the way on', async () => {
    const { user } = library(many(30));
    await ready();

    expect(titles()).toEqual(numbers(30, 19));
    expect(pager()?.textContent).toContain('Pagina 1 di 3');
    expect(link('Pagina precedente')).toBeNull();

    await user.click(link('Pagina successiva') as HTMLElement);

    await waitFor(() => expect(titles()).toEqual(numbers(18, 7)));
    expect(window.location.hash).toBe('#/?page=2');
    expect(within(pager() as HTMLElement).getByRole('status').textContent).toBe('Pagina 2 di 3');
    expect(document.activeElement).toBe(list());
  });

  it('go back and forth with the history', async () => {
    const { user } = library(many(30));
    await ready();
    await user.click(link('Pagina successiva') as HTMLElement);
    await waitFor(() => expect(window.location.hash).toBe('#/?page=2'));

    await go('back');
    expect(titles()).toEqual(numbers(30, 19));
    expect(document.activeElement).toBe(list());
    await go('forward');
    expect(titles()).toEqual(numbers(18, 7));
  });

  it('are kept by the address, without taking the focus on arrival', async () => {
    window.history.replaceState(null, '', '#/?page=3');
    library(many(30));
    await ready();

    expect(titles()).toEqual(numbers(6, 1));
    expect(document.activeElement).not.toBe(list());
  });

  it.each([
    ['#/?page=9', '#/?page=3', 6],
    ['#/?page=0', '#/', 12],
    ['#/?page=x', '#/', 12],
  ])('fall back from %s to one there is', async (asked, address, shown) => {
    window.history.replaceState(null, '', asked);
    library(many(30));
    await ready();

    await waitFor(() => expect(window.location.hash).toBe(address));
    expect(titles()).toHaveLength(shown);
  });

  it('start again from the first when the order changes, the focus staying on it', async () => {
    window.history.replaceState(null, '', '#/?page=2');
    const { user } = library(many(30));
    await ready();

    await user.selectOptions(sort(), 'title');

    expect(window.location.hash).toBe('#/');
    expect(titles()).toEqual(numbers(1, 12));
    expect(document.activeElement).toBe(sort());
  });

  it('leave a way back to the page the order was changed on', async () => {
    const { user } = library(many(30));
    await ready();
    await user.click(link('Pagina successiva') as HTMLElement);
    await waitFor(() => expect(window.location.hash).toBe('#/?page=2'));
    await user.selectOptions(sort(), 'title');

    await go('back');

    expect(window.location.hash).toBe('#/?page=2');
    expect(titles()).toEqual(numbers(13, 24));
  });

  it('start again from the first when the books are narrowed, and count all of them', async () => {
    window.history.replaceState(null, '', '#/?page=2');
    const { user } = library(many(30, (n) => ({ audience: { minAge: n <= 20 ? 6 : 14 } })));
    await ready();
    expect(screen.getByTestId('shelf-count').textContent).toBe('30 libri');

    await user.selectOptions(screen.getByRole('combobox', { name: 'Età di chi legge' }), '6');

    expect(window.location.hash).toBe('#/?age=6');
    expect(screen.getByTestId('shelf-count').textContent).toBe('20 libri');
    expect(pager()?.textContent).toContain('Pagina 1 di 2');
  });

  it('are where the reader comes back to from a book', async () => {
    window.history.replaceState(null, '', '#/?page=2');
    const { user } = library(many(30));
    await ready();

    await user.click(screen.getAllByRole('link', { name: 'Leggi' })[0] as HTMLElement);
    await user.click(await screen.findByRole('link', { name: 'Libreria' }));

    await waitFor(() => expect(window.location.hash).toBe('#/?page=2'));
  });

  it('are announced in the language of the reader', async () => {
    library(many(13), ['en-GB']);

    expect(await screen.findByRole('navigation', { name: 'Pages' })).toHaveProperty(
      'textContent',
      expect.stringContaining('Page 1 of 2'),
    );
    expect(screen.getByRole('link', { name: 'Next page' })).toBeDefined();
  });
});

describe('scrolling', () => {
  it('goes to the top of the list with the page', async () => {
    const scrolled = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
    const { user } = library(many(13));
    await ready();
    expect(scrolled).not.toHaveBeenCalled();

    await user.click(link('Pagina successiva') as HTMLElement);

    await waitFor(() => expect(scrolled).toHaveBeenCalledWith({ block: 'start' }));
    expect(scrolled.mock.contexts.at(-1)).toBe(list());
    scrolled.mockRestore();
  });
});
