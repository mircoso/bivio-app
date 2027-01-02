/** The adverts of the house: off unless switched on, and then only where they may be. */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCatalogue, type Book, type WholeCatalogue } from '../books/catalogue';
import { memoryStore } from '../saves/store';
import { ADS, advertHooks, type HouseAd } from '../support/ads';
import { NO_COUNTER } from '../counter/deferred';
import { createDonation } from '../support/donation';
import { DONATE_URL } from '../support/links';
import { catalogueOf, english, italian, modules, story } from '../testing/book';
import { App } from './App';

function book(id: string, minAge?: number): Book {
  const found = modules(
    id,
    { ...story, id, ...(minAge === undefined ? {} : { audience: { minAge } }) },
    { it: { ...italian, title: id }, en: english },
  );
  const [made] = loadCatalogue(found.stories, found.locales).books;
  return made as Book;
}

/** A shelf of books for adults: the finished one and two others. */
const grown = (): WholeCatalogue =>
  catalogueOf(book('mine', 18), book('other', 18), book('third', 18));

/** With a book for children beside them. */
const mixed = (young?: number): WholeCatalogue =>
  catalogueOf(book('mine', 18), book('young', young), book('third', 18));

const house = [...ADS.house];
const only = (...ads: HouseAd[]) => {
  ADS.books = false;
  ADS.house.splice(0, ADS.house.length, ...ads);
};

const address = (search: string, hash = '') =>
  window.history.replaceState(null, '', `/${search}${hash}`);

beforeEach(() => {
  address('?ads=house');
  // Not as committed: adverts are in books alone.
  ADS.slots.library.enabled = true;
});
afterEach(() => {
  ADS.slots.library.enabled = false;
  only(...house);
  ADS.books = true;
  address('');
});

function app(catalogue = grown()) {
  const user = userEvent.setup();
  const view = render(
    <App
      catalogue={catalogue}
      openStore={async () => memoryStore()}
      newSeed={() => 1}
      preferredLanguages={['it']}
      donation={createDonation({ storage: localStorage })}
    />,
  );
  return { user, ...view };
}

const slot = () => document.querySelector('.ad-slot');
const advert = () => screen.findByRole('region', { name: 'Pubblicità' });
const listed = () => screen.findByRole('heading', { name: 'mine' });
const age = () => screen.getByRole('combobox', { name: 'Età di chi legge' });

async function finish(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
  await user.type(screen.getByRole('textbox'), 'Ada');
  await user.click(screen.getByRole('button', { name: 'Conferma' }));
  // Nothing of it on the pages of a book.
  expect(slot()).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Esci' }));
}

describe('with the adverts off, as the app is published', () => {
  beforeEach(() => address(''));

  it('has no trace of one in the library nor at an ending', async () => {
    const { user } = app();
    await listed();
    expect(slot()).toBeNull();
    expect(screen.queryByText('Pubblicità')).toBeNull();

    act(() => void (window.location.hash = '#/book/mine'));
    await finish(user);

    expect(slot()).toBeNull();
    expect(screen.queryByText('Pubblicità')).toBeNull();
  });
});

describe('the advert of the library', () => {
  it('is one, after the first book, and its link says it is an advert', async () => {
    app();
    const region = await advert();

    const entries = [...document.querySelectorAll('.books > li')];
    expect(entries).toHaveLength(4);
    expect(entries.indexOf(region.closest('li') as Element)).toBe(1);
    expect(document.querySelectorAll('.ad-slot')).toHaveLength(1);
    const link = region.querySelector('a') as HTMLAnchorElement;
    expect(link.getAttribute('aria-label')).toBe(`Pubblicità: ${link.textContent}`);
  });

  it.each([
    ['a book for children', 6],
    ['a book for 14 and up', 14],
    ['a book for 17 and up', 17],
    ['a book that declares no age', undefined],
  ])('is not there beside %s, not even to ask for a donation', async (_label, young) => {
    app(mixed(young));
    await listed();

    expect(slot()).toBeNull();
  });

  it('is not on a page of grown books when a book for children is on another', async () => {
    const books = Array.from({ length: 12 }, (_, i) => book(`grown-${i + 10}`, 18));
    app(catalogueOf(...books, book('young', 6)));
    await screen.findByRole('heading', { name: 'grown-10' });

    expect(screen.queryByRole('heading', { name: 'young' })).toBeNull();
    expect(slot()).toBeNull();
  });

  it('is made anew at each page, so it does not come to one turned to with no network', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const { user } = app(
      catalogueOf(...Array.from({ length: 14 }, (_, i) => book(`b-${i + 10}`, 18))),
    );
    await advert();
    online.mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event('offline')));
    // The room of the screen already read is kept.
    expect(slot()).not.toBeNull();

    await user.click(screen.getByRole('link', { name: 'Pagina successiva' }));
    await screen.findByRole('heading', { name: 'b-22' });

    expect(slot()).toBeNull();
    online.mockRestore();
  });

  it('is not there for who asks for books from 14 to 17', async () => {
    const { user } = app(mixed(15));
    await listed();

    await user.selectOptions(age(), '14');
    await screen.findByRole('heading', { name: 'young' });

    expect(screen.queryByRole('heading', { name: 'mine' })).toBeNull();
    expect(slot()).toBeNull();
  });

  it('is not there as committed', async () => {
    ADS.slots.library.enabled = false;
    app();
    await listed();

    expect(slot()).toBeNull();
  });

  it('is not there with no network, and does not come into a screen already read', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { unmount } = app();
    await listed();
    expect(slot()).toBeNull();
    online.mockReturnValue(true);
    act(() => void window.dispatchEvent(new Event('online')));
    expect(slot()).toBeNull();
    unmount();

    app();
    await advert();
    online.mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event('offline')));
    // Its room stays, so that nothing moves, and says it is not to be seen.
    expect(document.querySelector('.ad-room[data-offline]')).not.toBeNull();

    // A screen shown anew has no place for it.
    act(() => void (window.location.hash = '#/about'));
    await screen.findByRole('heading', { level: 1, name: 'Informazioni su Bivio' });
    act(() => void (window.location.hash = ''));
    await listed();
    expect(slot()).toBeNull();
  });

  it('is not on the page about the app', async () => {
    address('?ads=house', '#/about');
    app();
    await screen.findByRole('heading', { level: 1 });
    expect(slot()).toBeNull();
  });

  it('opens a sponsor apart, and tells who listens', async () => {
    const shown = vi.spyOn(advertHooks, 'onAdvertShown');
    const followed = vi.spyOn(advertHooks, 'onAdvertFollowed');
    only({
      id: 'shop',
      titleKey: 'ad.donate.title',
      textKey: 'ad.donate.text',
      href: 'https://sponsor.example/',
    });
    const { user } = app();
    const link = (await advert()).querySelector('a') as HTMLAnchorElement;

    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer sponsored');
    // It is told once it is drawn, which may be a moment after it is there.
    await vi.waitFor(() => expect(shown).toHaveBeenCalledWith({ id: 'shop', slot: 'library' }));
    expect(followed).not.toHaveBeenCalled();
    link.addEventListener('click', (event) => event.preventDefault());
    await user.click(link);
    expect(followed).toHaveBeenCalledWith({ id: 'shop', slot: 'library' });
  });
});

describe('the advert of an ending', () => {
  it('is under the invitation, of another book', async () => {
    address('?ads=house', '#/book/mine');
    const { user } = app();
    await finish(user);

    const region = await advert();
    const invite = screen.getByRole('region', { name: 'Sostieni Bivio' });
    expect(invite.compareDocumentPosition(region)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // Not the one just finished.
    const link = region.querySelector('a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toMatch(/^#\/book\/(other|third)$/);
    expect(link.textContent).toMatch(/^(other|third)$/);
    expect(link.querySelector('[lang]')?.getAttribute('lang')).toBe('it');
  });

  it.each([
    ['for 14 and up', 14],
    ['for 17 and up', 17],
    ['that declares no age', undefined],
  ])('is not there after a book %s', async (_label, minAge) => {
    address('?ads=house', '#/book/mine');
    const { user } = app(catalogueOf(book('mine', minAge), book('other', 18)));
    await finish(user);

    await screen.findByRole('region', { name: 'Sostieni Bivio' });
    expect(slot()).toBeNull();
  });
});

describe('the pages of the opinions', () => {
  it('have no advert, though the library they belong to has one', async () => {
    address('?ads=house', '#/book/mine/opinions');
    app();

    await screen.findByRole('heading', { level: 1 });
    await screen.findByText('In questa copia le opinioni non ci sono.');

    expect(slot()).toBeNull();
  });
});

describe('what the app says of itself', () => {
  it('is the same with adverts and without, and true in both', async () => {
    for (const search of ['', '?ads=house', '?ads=adsense']) {
      address(search, '#/about');
      const { unmount } = app();
      await screen.findByText(
        'Bivio è gratuito. Nei libri per bambini e ragazzi non c’è pubblicità.',
      );
      unmount();
    }
  });
});

describe('what an advert tells', () => {
  it('is nothing to the counter of visits', async () => {
    const donate = vi.fn();
    only({
      id: 'donate',
      titleKey: 'ad.donate.title',
      textKey: 'ad.donate.text',
      href: DONATE_URL,
    });
    const user = userEvent.setup();
    render(
      <App
        catalogue={grown()}
        openStore={async () => memoryStore()}
        newSeed={() => 1}
        preferredLanguages={['it']}
        counter={{ ...NO_COUNTER, donate }}
      />,
    );
    const link = (await advert()).querySelector('a') as HTMLAnchorElement;
    link.addEventListener('click', (event) => event.preventDefault());

    await user.click(link);

    expect(donate).not.toHaveBeenCalled();
    // The hooks as they are carry nothing anywhere.
    expect(advertHooks.onAdvertShown({ id: 'donate', slot: 'library' })).toBeUndefined();
    expect(advertHooks.onAdvertFollowed({ id: 'donate', slot: 'library' })).toBeUndefined();
  });
});

describe('a book that waits, on the shelf of its administrator', () => {
  /** The same shelf, with one of its books not published. */
  const waiting = (id: string, { books, ...rest }: WholeCatalogue = grown()) => ({
    ...rest,
    books: books.map((one) => (one.id === id ? { ...one, waiting: true } : one)),
  });

  it('has no advert at its ending', async () => {
    address('?ads=house', '#/book/mine');
    const { user } = app(waiting('mine'));

    await finish(user);

    expect(slot()).toBeNull();
  });

  it.each([
    [
      'is not offered by an advert',
      waiting('other', catalogueOf(book('mine', 18), book('other', 18))),
      0,
    ],
    ['would be, were it published', catalogueOf(book('mine', 18), book('other', 18)), 1],
  ])('%s', async (_case, catalogue, adverts) => {
    // Only the books of the shelf can be advertised.
    ADS.house.splice(0);
    address('?ads=house', '#/book/mine');
    const { user } = app(catalogue as WholeCatalogue);

    await finish(user);

    expect(document.querySelectorAll('.ad-slot')).toHaveLength(adverts);
  });
});
