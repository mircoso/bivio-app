/** What the screens tell the counter, and the switch that stops it. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCounter, type CountedWindow } from '../counter/counter';
import { memoryStore } from '../saves/store';
import { createDonation } from '../support/donation';
import { catalogueOf, sampleBook } from '../testing/book';
import { App } from './App';

const catalogue = catalogueOf(sampleBook());

/** A link that leaves the app is not followed here. */
const stay = (event: Event) => {
  if ((event.target as Element).closest('a[target="_blank"]')) {
    event.preventDefault();
  }
};
beforeEach(() => document.addEventListener('click', stay));
afterEach(() => document.removeEventListener('click', stay));

function app({
  navigator = { onLine: true } as CountedWindow['navigator'],
  endpoint = 'https://counter.test/count',
  store = memoryStore(),
  storage = localStorage as Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
} = {}) {
  const counted: string[] = [];
  const counter = createCounter({
    endpoint,
    officialHosts: ['bivio.test'],
    window: {
      location: { hostname: 'bivio.test', origin: 'https://bivio.test' },
      navigator,
      document: { referrer: '' },
    },
    storage,
    send: (address) => void counted.push(new URL(address).searchParams.get('p') as string),
  });
  const user = userEvent.setup();
  const view = render(
    <StrictMode>
      <App
        catalogue={catalogue}
        openStore={async () => store}
        newSeed={() => 1}
        preferredLanguages={['it']}
        donation={createDonation({ storage: localStorage })}
        counter={counter}
      />
    </StrictMode>,
  );
  return { user, store, counted, counter, ...view };
}

const button = (name: string) => screen.getByRole('button', { name });

async function toTheEnding(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
  await user.type(screen.getByRole('textbox'), 'Ada');
  await user.click(button('Conferma'));
  await user.click(button('Esci'));
}

describe('what the screens count', () => {
  it('is nothing on the library, and a book once when it is opened', async () => {
    const { user, counted } = app();
    const link = await screen.findByRole('link', { name: 'Leggi' });
    expect(counted).toEqual([]);

    await user.click(link);
    await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
    await screen.findByRole('textbox');

    expect(counted).toEqual(['/bivio/open/sample']);
  });

  it('is the ending once, by the book alone, and neither the name nor the choices', async () => {
    window.location.hash = '#/book/sample';
    const { user, counted } = app();

    await toTheEnding(user);

    await screen.findByRole('region', { name: 'Sostieni bivio' });
    expect(counted).toEqual(['/bivio/open/sample', '/bivio/ending/sample']);
  });

  it('is not an ending read again from the saved game', async () => {
    window.location.hash = '#/book/sample';
    const first = app();
    await toTheEnding(first.user);
    first.unmount();

    window.location.hash = '#/book/sample/read';
    const again = app({ store: first.store });

    await screen.findByRole('article');
    expect(again.counted).toEqual(['/bivio/open/sample']);
  });

  it('is the link to donate, wherever it is used', async () => {
    window.location.hash = '#/book/sample';
    const { user, counted } = app();
    await toTheEnding(user);

    await user.click(await screen.findByRole('link', { name: 'Dona' }));
    window.location.hash = '#/';
    await screen.findByRole('link', { name: 'Informazioni' });
    await user.click(screen.getByRole('link', { name: 'Dona' }));
    await user.click(screen.getByRole('link', { name: 'Informazioni' }));
    await screen.findByRole('heading', { level: 1, name: 'Informazioni su bivio' });
    await user.pointer({
      keys: '[MouseMiddle]',
      target: screen.getByRole('link', { name: 'Dona' }),
    });

    expect(counted.filter((one) => one === '/bivio/donate')).toHaveLength(3);
  });
});

describe('the switch in the page about the app', () => {
  const about = async (options: Parameters<typeof app>[0] = {}) => {
    window.location.hash = '#/about';
    const rendered = app(options);
    await screen.findByRole('heading', { level: 1 });
    return rendered;
  };
  const box = () =>
    screen.getByRole('checkbox', { name: 'Non contare le mie visite' }) as HTMLInputElement;

  it('says what is counted, and stops the counting once checked', async () => {
    const { user, counted, unmount } = await about();
    expect(screen.getByText(/GoatCounter/)).toBeTruthy();
    expect(box().checked).toBe(false);
    expect(screen.queryByText(/il conteggio è spento/)).toBeNull();

    await user.click(box());
    await user.click(screen.getByRole('link', { name: 'Dona' }));

    expect(box().checked).toBe(true);
    expect(counted).toEqual([]);
    unmount();
    await about();
    expect(box().checked).toBe(true);
  });

  it('says truthfully what is sent and what is kept of it', async () => {
    await about();

    const said = screen.getByText(/GoatCounter/).textContent ?? '';
    expect(said).toMatch(/sito da cui arrivi/);
    expect(said).toMatch(/8 ore/);
    expect(said).toMatch(/totali/);
    expect(said).toMatch(/lingua/);
    expect(said).not.toMatch(/schermo/);
  });

  it('says where the choice cannot be kept on this device', async () => {
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
      removeItem: () => undefined,
    };
    const { user } = await about({ storage: full });
    expect(screen.queryByText(/non permette di conservare/)).toBeNull();

    await user.click(box());

    expect(box().checked).toBe(true);
    expect(screen.getByText(/non permette di conservare/)).toBeTruthy();
  });

  it('says that the browser already asks not to be counted', async () => {
    await about({ navigator: { onLine: true, globalPrivacyControl: true } });

    expect(box().checked).toBe(true);
    expect(box().disabled).toBe(true);
    expect(screen.getByText(/Il tuo browser chiede di non essere tracciato/)).toBeTruthy();
  });

  it('says so where this copy counts nothing', async () => {
    await about({ endpoint: '' });

    expect(screen.getByText(/il conteggio è spento/)).toBeTruthy();
    expect(box().checked).toBe(false);
  });
});
