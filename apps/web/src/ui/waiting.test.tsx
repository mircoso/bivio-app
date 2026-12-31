/** The books that are not the same for everyone, on the screens: those that wait and those withdrawn. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookCard } from '../books/library';
import { createLiveShelf } from '../books/live';
import { ADMINISTRATOR } from '../books/shared';
import { NO_COUNTER } from '../counter/deferred';
import type { Opinions } from '../opinions/client';
import { memoryStore } from '../saves/store';
import { createDonation } from '../support/donation';
import { BASE, cardOf, libraryOf, server, version } from '../testing/device';
import { App } from './App';

const sample = version(1);
const early = version(1, 'early', true);
const named = (card: BookCard, title: string): BookCard => ({
  ...card,
  texts: { it: { title } },
});
const earlyCard = named(cardOf('early', early.file), 'Una bozza');

let served: ReturnType<typeof server>;
beforeEach(() => {
  served = server({ ...sample.files, ...early.files });
  says('shelf', { add: [], hide: [] });
});
const says = (what: 'shelf' | 'awaiting', body: object) =>
  served.files.set(`new-books/${what}.json`, JSON.stringify({ format: 1, ...body }));
/** The device of the administrator, signed in. */
function signedIn(held: string[] = []) {
  localStorage.setItem(ADMINISTRATOR, '1');
  says('awaiting', { books: [earlyCard], held, until: Date.now() + 60_000 });
}

function app({ store = memoryStore() } = {}) {
  const shelf = createLiveShelf({
    library: libraryOf({ sample: sample.file }),
    base: BASE,
    fetcher: (url) => served.fetcher(url),
    ask: (url) => served.fetcher(url),
    caches: null,
    storage: localStorage,
  });
  const counter = { ...NO_COUNTER, opened: vi.fn(), ended: vi.fn() };
  const opinions = {
    knownRatings: () => null,
    ratings: async () => ({ early: { average: 5, count: 1 }, sample: { average: 4, count: 2 } }),
  } as unknown as Opinions;
  const user = userEvent.setup();
  const view = render(
    <StrictMode>
      <App
        catalogue={shelf.snapshot()}
        shelf={shelf}
        openStore={async () => store}
        newSeed={() => 1}
        preferredLanguages={['it']}
        donation={createDonation({ storage: localStorage })}
        counter={counter}
        opinions={opinions}
      />
    </StrictMode>,
  );
  return { user, store, counter, shelf, refresh: () => act(() => shelf.refresh()), ...view };
}
const titles = () => screen.getAllByRole('heading', { level: 2 }).map((title) => title.textContent);
const entry = (title: string) =>
  within(screen.getByRole('heading', { level: 2, name: title }).closest('li') as HTMLElement);
const button = (name: string) => screen.findByRole('button', { name });

describe('a book that waits, for its administrator', () => {
  it('is among the others with its mark, and without what readers thought of it', async () => {
    signedIn();
    const { refresh } = app();
    await screen.findByRole('heading', { level: 1 });
    await refresh();

    expect(entry('Una bozza').getByText('In attesa')).toBeTruthy();
    expect(entry('Una bozza').queryByText(/su 5|★/)).toBeNull();
    expect(screen.getAllByText('In attesa')).toHaveLength(1);
  });

  it('is read to the end, and neither counted, nor asked opinions or a donation of', async () => {
    signedIn();
    window.location.hash = '#/book/early';
    const { user, refresh, counter } = app();
    await refresh();

    expect(await screen.findByText(/lo vedi solo tu/)).toBeTruthy();
    await user.click(await button('Comincia a leggere'));
    await user.type(screen.getByRole('textbox'), 'Ada');
    await user.click(await button('Conferma'));
    await user.click(await button('Esci'));

    await screen.findByText(/Finale|finale/);
    expect(screen.queryByRole('region', { name: /Sostieni/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /opinioni/i })).toBeNull();
    expect(counter.opened).not.toHaveBeenCalled();
    expect(counter.ended).not.toHaveBeenCalled();
  });

  it('has its opinions closed, at their own address too', async () => {
    signedIn();
    window.location.hash = '#/book/early';
    const { refresh } = app();
    await refresh();
    expect(await screen.findByText(/Le opinioni si aprono quando/)).toBeTruthy();

    act(() => {
      window.location.hash = '#/book/early/opinions';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });

    expect(await screen.findByText(/Le opinioni si aprono quando/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Invia/ })).toBeNull();
  });

  it('closes while it is read once the session is over, with nothing of it left', async () => {
    signedIn();
    window.location.hash = '#/book/early';
    const { user, refresh, container } = app();
    await refresh();
    await user.click(await button('Comincia a leggere'));
    localStorage.removeItem(ADMINISTRATOR);

    await refresh();

    // The game is on the device, and it says so; the book is not.
    expect(await screen.findByText(/Questo libro per ora non è disponibile/)).toBeTruthy();
    expect(container.textContent).not.toContain('Una bozza');
  });

  it('is one of the app that was withdrawn too', async () => {
    signedIn(['sample']);
    says('shelf', { add: [], hide: ['sample'] });
    const { refresh } = app();
    await screen.findByRole('heading', { level: 1 });
    await refresh();

    expect(screen.getAllByText('In attesa')).toHaveLength(2);
  });
});

describe('a book withdrawn, for a reader', () => {
  const withdrawn = () => says('shelf', { add: [], hide: ['sample'] });

  it('leaves the library as soon as it is known, if nobody is using it', async () => {
    const { refresh } = app();
    await screen.findByRole('link', { name: 'Leggi' });
    withdrawn();
    await refresh();

    expect(screen.queryByRole('link', { name: 'Leggi' })).toBeNull();
  });

  it('stays where it is while the library is used, until the reader comes back to it', async () => {
    const { user, refresh } = app();
    await user.click(await screen.findByRole('heading', { level: 1 }));
    withdrawn();
    await refresh();
    expect(screen.getByRole('link', { name: 'Leggi' })).toBeTruthy();

    act(() => void document.dispatchEvent(new Event('visibilitychange')));

    expect(screen.queryByRole('link', { name: 'Leggi' })).toBeNull();
  });

  it('is read to the end if it is open, and then the game is said to be there', async () => {
    window.location.hash = '#/book/sample';
    const { user, refresh } = app();
    await refresh();
    await user.click(await button('Comincia a leggere'));
    withdrawn();
    await refresh();
    act(() => void document.dispatchEvent(new Event('visibilitychange')));

    await user.type(screen.getByRole('textbox'), 'Ada');
    await user.click(await button('Conferma'));
    await user.click(screen.getByRole('link', { name: 'Libreria' }));
    expect(screen.queryByRole('link', { name: 'Continua a leggere' })).toBeNull();

    act(() => {
      window.location.hash = '#/book/sample';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(await screen.findByText(/La tua partita è ancora su questo dispositivo/)).toBeTruthy();
  });

  it('is a book there is not, for who never read it', async () => {
    withdrawn();
    window.location.hash = '#/book/sample';
    const { refresh } = app();
    await refresh();

    expect(await screen.findByText('Questo libro non c’è.')).toBeTruthy();
  });
});

describe('a book published since this version of the app', () => {
  it('is not said to be missing before the server has answered', async () => {
    window.location.hash = '#/book/early';
    const { refresh } = app();
    expect(await screen.findByText('Apro il libro')).toBeTruthy();
    expect(screen.queryByText('Questo libro non c’è.')).toBeNull();
    says('shelf', { add: [earlyCard], hide: [] });

    await refresh();

    expect(await button('Comincia a leggere')).toBeTruthy();
    expect(screen.queryByText(/lo vedi solo tu/)).toBeNull();
  });

  it('is in the library with the others', async () => {
    says('shelf', { add: [earlyCard], hide: [] });
    const { refresh } = app();
    await screen.findByRole('heading', { level: 1 });
    await refresh();

    expect(titles()).toHaveLength(2);
    expect(screen.queryByText('In attesa')).toBeNull();
  });
});
