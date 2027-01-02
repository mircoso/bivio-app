/** The page about the app, and the ways to support it. */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import pkg from '../../package.json';
import notices from '../about/third-party.json';
import { memoryStore } from '../saves/store';
import { createDonation, type Donation } from '../support/donation';
import { DONATE_URL, SOURCE_URL } from '../support/links';
import { catalogueOf, sampleBook } from '../testing/book';
import { App } from './App';
import { readTheQuestion } from '../testing/question';

const catalogue = catalogueOf(sampleBook());

function app({
  donation = createDonation({ storage: localStorage }),
  store = memoryStore(),
}: { donation?: Donation; store?: ReturnType<typeof memoryStore> } = {}) {
  const user = userEvent.setup();
  const view = render(
    <App
      catalogue={catalogue}
      openStore={async () => store}
      newSeed={() => 1}
      preferredLanguages={['it']}
      donation={donation}
    />,
  );
  return { user, store, ...view };
}

/** A link that leaves the app: nothing is asked of the other site until it is chosen. */
function expectOutside(link: HTMLElement, address: string) {
  expect(link.getAttribute('href')).toBe(address);
  expect(link.getAttribute('target')).toBe('_blank');
  expect(link.getAttribute('rel')).toBe('noopener noreferrer');
}

const button = (name: string) => screen.getByRole('button', { name });
const invitation = () => screen.queryByRole('region', { name: 'Sostieni Bivio' });

async function begin(user: ReturnType<typeof userEvent.setup>) {
  window.location.hash = '#/book/sample';
  await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
  await user.type(screen.getByRole('textbox'), 'Ada');
  await user.click(button('Conferma'));
}

const finish = async (user: ReturnType<typeof userEvent.setup>) => user.click(button('Esci'));

describe('the page about the app', () => {
  it('is reached from the library, takes the focus and leads back', async () => {
    const { user } = app();

    await user.click(await screen.findByRole('link', { name: 'Informazioni' }));

    const title = await screen.findByRole('heading', { level: 1, name: 'Informazioni su Bivio' });
    expect(window.location.hash).toBe('#/about');
    expect(document.activeElement).toBe(title);
    expect(document.title).toBe('Informazioni su Bivio');
    expect(screen.getByRole('link', { name: 'Libreria' }).getAttribute('href')).toBe('#/');
  });

  // Only a copy with opinions speaks of who writes them.
  it('says nothing of who writes the opinions where there are none', async () => {
    window.location.hash = '#/about';
    app();

    await screen.findByRole('heading', { level: 1 });
    expect(screen.getByRole('main').textContent).not.toContain('almeno 18 anni');
  });

  it('leads to the privacy page of its language', async () => {
    window.location.hash = '#/about';
    const { user } = app();

    const link = await screen.findByRole('link', { name: 'Informativa sulla privacy' });
    expect(link.getAttribute('href')).toBe('./privacy');
    await user.click(screen.getByRole('combobox', { name: 'Lingua' }));
    await user.click(screen.getByRole('option', { name: 'English' }));
    expect(screen.getByRole('link', { name: 'Privacy notice' }).getAttribute('href')).toBe(
      './privacy-en',
    );
  });

  it('gives version, licence, sources, what is carried of others and how to donate', async () => {
    window.location.hash = '#/about';
    app();

    await screen.findByRole('heading', { level: 1 });
    const main = within(screen.getByRole('main'));
    expect(main.getByText(`Versione ${pkg.version}`)).toBeTruthy();
    expect(main.getByText('Copyright (C) 2026 Mirco Solato')).toBeTruthy();
    expect(main.getByText(/GNU Affero General Public License, versione 3/)).toBeTruthy();
    expect(main.getByText(/ovunque si trovi.*tutti i diritti riservati/)).toBeTruthy();
    // The texts of the licences arrive on their own: the page does not wait for them.
    expect(await main.findByText(/GNU AFFERO GENERAL PUBLIC LICENSE/)).toBeTruthy();
    expectOutside(main.getByRole('link', { name: 'Sorgenti su GitHub' }), SOURCE_URL);
    expect(DONATE_URL).toBe('https://ko-fi.com/mircoso');
    expectOutside(main.getByRole('link', { name: 'Dona' }), DONATE_URL);
    expect(notices.length).toBeGreaterThan(0);
    for (const { name, version, license, source } of notices) {
      expectOutside(main.getByRole('link', { name: `${name} ${version}` }), source);
      expect(main.getByText(`Licenza di ${name}`)).toBeTruthy();
      expect(main.getAllByText(license, { exact: false }).length).toBeGreaterThan(0);
    }
  });
});

describe('supporting the app', () => {
  it('can always be done from the library', async () => {
    app();

    expectOutside(await screen.findByRole('link', { name: 'Dona' }), DONATE_URL);
  });

  it('is proposed at an ending, never while reading', async () => {
    const { user } = app();
    await begin(user);
    expect(invitation()).toBeNull();

    await finish(user);

    const panel = invitation() as HTMLElement;
    expectOutside(within(panel).getByRole('link', { name: 'Dona' }), DONATE_URL);
    expect(within(panel).getByRole('button', { name: 'Non mostrare più' })).toBeTruthy();
    // The reader is still on the page of the ending.
    expect(document.activeElement).toBe(screen.getByRole('article'));
  });

  it('is proposed once a day, however many endings are reached', async () => {
    let now = new Date(2026, 11, 30, 12);
    const { user } = app({
      donation: createDonation({ storage: localStorage, now: () => now }),
    });
    await begin(user);
    await finish(user);
    await user.click(button('Ricomincia'));
    await readTheQuestion();
    await user.click(button('Ricomincia e tieni le scoperte'));
    expect(invitation()).toBeNull();
    await user.type(screen.getByRole('textbox'), 'Ada');
    await user.click(button('Conferma'));
    await finish(user);
    expect(invitation()).toBeNull();

    now = new Date(2026, 11, 31, 12);
    await user.click(button('Ricomincia'));
    await readTheQuestion();
    await user.click(button('Ricomincia e tieni le scoperte'));
    await user.type(screen.getByRole('textbox'), 'Ada');
    await user.click(button('Conferma'));
    await finish(user);

    expect(invitation()).not.toBeNull();
  });

  it.each(['Non mostrare più', 'Non ora'])(
    'leaves the focus on the page after "%s"',
    async (name) => {
      const donation = createDonation({ storage: localStorage });
      const { user } = app({ donation });
      await begin(user);
      await finish(user);

      await user.click(button(name));

      expect(invitation()).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole('article'));
    },
  );

  it('stays away for good once refused', async () => {
    const { user } = app();
    await begin(user);
    await finish(user);

    await user.click(button('Non mostrare più'));

    expect(createDonation({ storage: localStorage, now: () => new Date(2030, 0, 1) }).due()).toBe(
      false,
    );
  });

  it('is not proposed when a finished game is only opened again', async () => {
    const donation = createDonation({ storage: null });
    const { user, store, unmount } = app({ donation: createDonation({ storage: null }) });
    await begin(user);
    await finish(user);
    unmount();

    window.location.hash = '#/book/sample/read';
    app({ donation, store });
    await screen.findByRole('article');

    expect(invitation()).toBeNull();
    expect(donation.due()).toBe(true);
  });
});
