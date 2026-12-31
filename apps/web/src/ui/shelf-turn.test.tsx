/** A page turned before the library has caught up, and an order the device cannot keep. */
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLayoutEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCatalogue, type Catalogue } from '../books/catalogue';
import { memoryStore } from '../saves/store';
import { english, italian, modules, story } from '../testing/book';
import { App } from './App';

/** What happens to the address between a drawing of the library and what follows it. */
const between = vi.hoisted(() => ({ turn: null as string | null }));

// Drawn once for each book of the page: its layout effect runs after the library is drawn and
// before the effects of the library itself, which is when a link can be pressed.
vi.mock('./BookRating', () => ({
  BookRating: function Turning() {
    useLayoutEffect(() => {
      if (between.turn !== null) {
        window.history.pushState(null, '', between.turn);
        between.turn = null;
      }
    });
    return null;
  },
}));

function catalogue(count: number): Catalogue {
  const all = Array.from({ length: count }, (_, i) => {
    const id = `libro-${String(i + 1).padStart(2, '0')}`;
    return modules(id, { ...story, id }, { it: { ...italian, title: id }, en: english });
  });
  return loadCatalogue(
    Object.assign({}, ...all.map((folder) => folder.stories)),
    Object.assign({}, ...all.map((folder) => folder.locales)),
  );
}

const library = (books: Catalogue) =>
  render(
    <App
      catalogue={books}
      openStore={async () => memoryStore()}
      newSeed={() => 1}
      preferredLanguages={['it']}
    />,
  );

const titles = () =>
  screen.queryAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
const ready = () => screen.findByRole('heading', { level: 1, name: 'Scegli un libro' });

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '#/');
});

describe('a page turned before the library has caught up with its drawing', () => {
  it('stays turned', async () => {
    between.turn = '#/?page=2';
    library(catalogue(13));
    await ready();

    expect(between.turn).toBeNull();
    expect(window.location.hash).toBe('#/?page=2');
    // The browser says of the new address a moment later.
    act(() => void window.dispatchEvent(new HashChangeEvent('hashchange')));
    await waitFor(() => expect(titles()).toEqual(['libro-13']));
  });
});

describe('an order the browser reads but cannot keep', () => {
  it('lasts for the visit, also back from a book', async () => {
    const full = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const user = userEvent.setup();
    library(catalogue(2));
    await ready();
    const sort = () => screen.getByRole('combobox', { name: 'Ordina per' });

    await user.selectOptions(sort(), 'title');
    await user.click(screen.getAllByRole('link', { name: 'Leggi' })[0] as HTMLElement);
    await user.click(await screen.findByRole('link', { name: 'Libreria' }));
    await ready();

    expect(sort()).toHaveProperty('value', 'title');
    full.mockRestore();
  });
});
