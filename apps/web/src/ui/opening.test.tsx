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
import { createShelf } from '../books/shelf';
import { english, italian, modules, story } from '../testing/book';
import { BASE, libraryOf, server, version } from '../testing/device';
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
  let pending: Promise<Opened> | null = null;
  // As the catalogue does: who asks while a request is on its way is given that one.
  const open = vi.fn(
    () =>
      (pending ??= new Promise<Opened>((resolve, reject) => {
        requests.push({
          arrive: (kept = null) => {
            opened = { book: all.books[0] as Opened['book'], kept: Promise.resolve(kept) };
            pending = null;
            resolve(opened);
          },
          fail: () => {
            pending = null;
            reject(new TypeError('Failed to fetch'));
          },
        });
      })),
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

  it('says that a book needs a newer app when it is written in a way this one does not know', async () => {
    const one = version(1);
    const file = JSON.parse(one.files[one.file] as string);
    file.story.chapters = [{ id: 'one', titleKey: 'title', start: 'hall', weather: 'rain' }];
    const catalogue = createShelf({
      library: libraryOf({ sample: one.file }),
      base: BASE,
      fetcher: server({ ...one.files, [one.file]: JSON.stringify(file) }).fetcher,
      caches: null,
    });
    const updates: Updates = {
      subscribe: () => () => undefined,
      snapshot: () => 'current',
      register: async () => undefined,
      check: vi.fn(async () => undefined),
      apply: vi.fn(async () => undefined),
      replaced: () => undefined,
    };
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.location.hash = '#/book/sample';
    const user = app({ catalogue, updates });

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Per leggere questo libro serve una versione più recente di bivio. Ricarica la pagina per aggiornare.',
    );
    // Asking again would bring the same file.
    expect(screen.queryByRole('button', { name: 'Riprova' })).toBeNull();
    expect(updates.check).toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Ricarica' }));
    expect(updates.apply).toHaveBeenCalled();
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

  // The request on its way was made without network: its failure says nothing of the one there is.
  it.each(['the first', "the reader's own"])(
    'asks again when the network comes back while %s request is on its way',
    async (which) => {
      const { catalogue, requests } = slow();
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      window.location.hash = '#/book/sample';
      const user = app({ catalogue });
      await vi.waitFor(() => expect(requests).toHaveLength(1));
      if (which !== 'the first') {
        await settle(() => requests[0]?.fail());
        await user.click(await screen.findByRole('button', { name: 'Riprova' }));
        await vi.waitFor(() => expect(requests).toHaveLength(2));
      }
      const onItsWay = requests.length;

      await settle(() => window.dispatchEvent(new Event('online')));
      await settle(() => requests[onItsWay - 1]?.fail());
      await vi.waitFor(() => expect(requests).toHaveLength(onItsWay + 1));
      await settle(() => requests[onItsWay]?.arrive());

      expect(await screen.findByRole('button', { name: 'Comincia a leggere' })).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  // A device says it is back online before what it asks for gets through.
  it('tries a few times more, spaced out, when the network it was told of is not there yet', async () => {
    const { catalogue, requests } = slow();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const later = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    try {
      window.location.hash = '#/book/sample';
      app({ catalogue });
      await vi.waitFor(() => expect(requests).toHaveLength(1));
      await settle(() => requests[0]?.fail());
      // Without word of the network there is nothing to try for.
      await later(60_000);
      expect(requests).toHaveLength(1);

      await settle(() => window.dispatchEvent(new Event('online')));
      await vi.waitFor(() => expect(requests).toHaveLength(2));
      await settle(() => requests[1]?.fail());
      expect(await screen.findByRole('alert')).toBeTruthy();
      await later(1000);
      expect(requests).toHaveLength(3);
      await settle(() => requests[2]?.fail());
      await later(4000);
      expect(requests).toHaveLength(4);
      await settle(() => requests[3]?.fail());
      // And then no more: the button and the next return of the network are still there.
      await later(60_000);
      expect(requests).toHaveLength(4);

      await settle(() => window.dispatchEvent(new Event('online')));
      await settle(() => requests[4]?.fail());
      await later(1000);
      await settle(() => requests[5]?.arrive());

      expect(await screen.findByRole('button', { name: 'Comincia a leggere' })).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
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
