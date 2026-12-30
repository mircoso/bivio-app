/** A book is brought when it is opened: what the reader sees meanwhile, and when it cannot be. */
import { serializeSave, type GameState } from '@bivio/engine';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Catalogue, WholeCatalogue } from '../books/catalogue';
import { loadCatalogue } from '../books/catalogue';
import type { Opened } from '../books/listing';
import { memoryStore, type SaveStore } from '../saves/store';
import type { Updates } from '../pwa/updates';
import { english, italian, modules, story } from '../testing/book';
import { App } from './App';

function whole(): WholeCatalogue {
  const found = modules('sample', story, { it: italian, en: english });
  return loadCatalogue(found.stories, found.locales);
}

/** The catalogue with its book still to be brought: `arrive` and `fail` settle each request. */
function slow() {
  const all = whole();
  const requests: { arrive: (kept?: boolean | null) => void; fail: () => void }[] = [];
  let opened: Opened | undefined;
  const open = vi.fn(
    () =>
      new Promise<Opened>((resolve, reject) => {
        requests.push({
          arrive: (kept = null) => {
            opened = { book: all.books[0] as Opened['book'], kept: Promise.resolve(kept) };
            resolve(opened);
          },
          fail: () => reject(new TypeError('Failed to fetch')),
        });
      }),
  );
  const catalogue: Catalogue = { ...all, peek: () => opened, open };
  return { catalogue, open, requests };
}

interface Options {
  catalogue: Catalogue;
  store?: SaveStore;
  updates?: Updates;
}

function app({ catalogue, store = memoryStore(), updates }: Options) {
  const user = userEvent.setup();
  render(
    <App
      catalogue={catalogue}
      openStore={async () => store}
      newSeed={() => 1}
      preferredLanguages={['it-IT']}
      {...(updates && { updates })}
    />,
  );
  return user;
}

/** Lets what has settled reach the screen. */
const settle = (what: () => void) => act(async () => void what());

const title = () => screen.getByRole('heading', { level: 1, name: italian.title as string });

describe('the library', () => {
  it('lists the books and offers to continue one without bringing any', async () => {
    const { catalogue, open } = slow();
    const store = memoryStore();
    const state = whole().books[0]?.engine.start({ seed: 1 }) as GameState;
    await store.write('sample', { game: serializeSave(state) });

    app({ catalogue, store });

    expect(await screen.findByRole('link', { name: /Continua a leggere/ })).toBeTruthy();
    expect(screen.getByText(italian.description as string)).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
  });
});

describe('opening a book', () => {
  it('has its title at once, then the book', async () => {
    const { catalogue, requests } = slow();
    window.location.hash = '#/book/sample';
    app({ catalogue });

    expect(await screen.findByText('Apro il libro')).toBeTruthy();
    const heading = title();
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    await settle(() => requests[0]?.arrive());

    expect(await screen.findByRole('button', { name: 'Comincia a leggere' })).toBeTruthy();
    // The same heading: the focus it may have stays.
    expect(title()).toBe(heading);
    expect(screen.queryByText('Apro il libro')).toBeNull();
  });

  it('says why a book cannot be had, and brings it when asked again', async () => {
    const { catalogue, requests } = slow();
    const updates: Updates = {
      subscribe: () => () => undefined,
      snapshot: () => 'current',
      register: async () => undefined,
      check: vi.fn(async () => undefined),
      apply: async () => undefined,
      replaced: () => undefined,
    };
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/book/sample';
    const user = app({ catalogue, updates });
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    await settle(() => requests[0]?.fail());

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Questo libro non è ancora su questo dispositivo',
    );
    expect(title()).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Comincia a leggere' })).toBeNull();
    // The file may be gone because a newer app is out.
    expect(updates.check).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Riprova' }));
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    await settle(() => requests[1]?.arrive());

    expect(await screen.findByRole('button', { name: 'Comincia a leggere' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    // The button used is gone: the focus is on the title of the book.
    expect(document.activeElement).toBe(title());
  });

  it('brings the book by itself once the network is back', async () => {
    const { catalogue, requests } = slow();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/book/sample/read';
    app({ catalogue });
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    await settle(() => requests[0]?.fail());
    await screen.findByRole('alert');

    await settle(() => window.dispatchEvent(new Event('online')));
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    await settle(() => requests[1]?.arrive());

    expect(await screen.findByRole('button', { name: 'Comincia a leggere' })).toBeTruthy();
  });

  it.each([
    [true, 'Questo libro è su questo dispositivo: si legge anche senza rete.'],
    [false, 'Non è stato possibile tenere tutto il libro su questo dispositivo.'],
  ])('says whether it has been kept to be read offline: %s', async (kept, words) => {
    const { catalogue, requests } = slow();
    window.location.hash = '#/book/sample';
    app({ catalogue });
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    await settle(() => requests[0]?.arrive(kept));

    expect(await screen.findByText(words, { exact: false })).toBeTruthy();
  });

  it('says nothing of it where nothing can be kept', async () => {
    const { catalogue, requests } = slow();
    window.location.hash = '#/book/sample';
    app({ catalogue });
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    await settle(() => requests[0]?.arrive(null));
    await screen.findByRole('button', { name: 'Comincia a leggere' });

    expect(screen.queryByText(/su questo dispositivo/)).toBeNull();
  });
});
