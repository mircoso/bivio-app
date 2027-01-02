/** The page of the opinions of a book, and what is said of them in the library and the book. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOpinions, type Opinions } from '../opinions/client';
import type { PostsPage, ReviewsPage, Submission } from '../opinions/contract';
import { memoryStore } from '../saves/store';
import { catalogueOf, sampleBook } from '../testing/book';
import { App } from './App';

const catalogue = catalogueOf(sampleBook());

const noReviews: ReviewsPage = { rating: null, items: [], next: null };
const noPosts: PostsPage = { items: [], next: null };

const review = {
  id: 2,
  name: 'Zoë',
  text: '<b>Bello</b> davvero: http://example.org',
  stars: 5,
  language: 'it',
  spoiler: false,
  date: '2026-12-30',
};
const spoiled = { ...review, id: 1, name: 'Bo', text: 'Il maggiordomo', stars: 2, spoiler: true };
const post = {
  id: 7,
  name: 'Ada',
  text: 'Chi ha trovato il segreto?',
  language: 'it',
  spoiler: false,
  date: '2026-12-29',
  replies: [{ id: 8, name: 'Bo', text: 'Io!', language: 'it', spoiler: false, date: '2026-12-30' }],
};

interface Service {
  reviews?: ReviewsPage;
  posts?: PostsPage;
  ratings?: Record<string, { average: number; count: number }>;
  /** What a submission is answered with. */
  answer?: () => Response;
  broken?: () => boolean;
}

function service({
  reviews = noReviews,
  posts = noPosts,
  ratings = {},
  answer = () => Response.json({ status: 'received' }, { status: 202 }),
  broken = () => false,
}: Service = {}) {
  const asked: string[] = [];
  const sent: Submission[] = [];
  const opinions = createOpinions({
    base: new URL('https://bivio.test/api/'),
    fetcher: async (address, init = {}) => {
      const url = new URL(address);
      asked.push(`${url.pathname}${url.search}`);
      if (broken()) {
        return new Response('no', { status: 500 });
      }
      if (init.method === 'POST') {
        sent.push(JSON.parse(init.body as string) as Submission);
        return answer();
      }
      if (url.pathname.endsWith('/ratings')) {
        return Response.json({ ratings });
      }
      return Response.json(url.pathname.endsWith('/reviews') ? reviews : posts);
    },
  });
  return { opinions, asked, sent };
}

function app(
  opinions?: Opinions,
  { language = 'it', store = memoryStore(), books = catalogue } = {},
) {
  const user = userEvent.setup();
  const view = render(
    <App
      catalogue={books}
      openStore={async () => store}
      newSeed={() => 1}
      preferredLanguages={[language]}
      {...(opinions && { opinions })}
    />,
  );
  return { user, store, ...view };
}

const OPINIONS = '#/book/sample/opinions';

async function opened(how: Service = {}) {
  window.location.hash = OPINIONS;
  const made = service(how);
  const rendered = app(made.opinions);
  await screen.findByRole('heading', { level: 1 });
  return { ...made, ...rendered };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;

function network(online: boolean) {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
}
afterEach(() => vi.restoreAllMocks());

describe('where the opinions are told of', () => {
  it('is the library, once the averages are there, and never before the books', async () => {
    let answer: (response: Response) => void = () => undefined;
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => (answer = resolve)));
    const opinions = createOpinions({ base: new URL('https://bivio.test/api/'), fetcher });
    app(opinions);
    expect(await screen.findByRole('link', { name: 'Leggi' })).toBeTruthy();
    expect(screen.queryByText(/su 5/)).toBeNull();
    // The averages are asked for once the books are shown: only then is there what to answer.
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalled());

    await act(async () =>
      answer(Response.json({ ratings: { sample: { average: 4.3, count: 12 } } })),
    );

    expect(await screen.findByText(/4,3 su 5 · 12 recensioni/)).toBeTruthy();
  });

  it('is the page of the book, with the way to them', async () => {
    window.location.hash = '#/book/sample';
    const { opinions } = service({ ratings: { sample: { average: 5, count: 1 } } });
    app(opinions);

    const link = await screen.findByRole('link', { name: 'Opinioni dei lettori' });

    expect(link.getAttribute('href')).toBe(OPINIONS);
    expect(await screen.findByText(/5,0 su 5 · 1 recensione/)).toBeTruthy();
  });

  it('is the ending of a book', async () => {
    window.location.hash = '#/book/sample';
    const { user } = app(service().opinions);
    await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
    await user.type(screen.getByRole('textbox'), 'Ada');
    await user.click(button('Conferma'));
    expect(screen.queryByRole('link', { name: 'Opinioni dei lettori' })).toBeNull();

    await user.click(button('Esci'));

    expect(screen.getByRole('link', { name: 'Opinioni dei lettori' })).toBeTruthy();
  });

  it('is nowhere in a copy with no service', async () => {
    const { user } = app();
    await user.click(await screen.findByRole('link', { name: 'Leggi' }));
    await screen.findByRole('button', { name: 'Comincia a leggere' });
    expect(screen.queryByRole('link', { name: 'Opinioni dei lettori' })).toBeNull();

    act(() => {
      window.location.hash = OPINIONS;
    });

    expect(await screen.findByText('In questa copia le opinioni non ci sono.')).toBeTruthy();
  });
});

describe('while writing is not open', () => {
  const paused = { paused: true };

  it('says so, and offers nothing to write in', async () => {
    await opened({
      reviews: { rating: { average: 5, count: 1 }, items: [review], next: null, ...paused },
      posts: { items: [post], next: null, ...paused },
    });

    expect(await screen.findByText(/La scrittura non è ancora aperta/)).toBeTruthy();
    expect(await screen.findByText(post.text)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Scrivi|Rispondi/ })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('invites nobody to write where there is nothing yet', async () => {
    await opened({
      reviews: { ...noReviews, ...paused },
      posts: { ...noPosts, ...paused },
    });

    expect(await screen.findByText('Nessuna recensione.')).toBeTruthy();
    expect(screen.queryByText(/scrivi la prima|comincia tu/)).toBeNull();
  });

  it('shows no form before it knows whether it is', async () => {
    window.location.hash = OPINIONS;
    app(
      createOpinions({
        base: new URL('https://bivio.test/api/'),
        fetcher: () => new Promise<Response>(() => undefined),
      }),
    );
    await screen.findByRole('heading', { level: 2, name: 'Recensioni' });

    expect(screen.queryByRole('button', { name: /Scrivi/ })).toBeNull();
    expect(screen.queryByText(/non è ancora aperta/)).toBeNull();
  });
});

describe('a book for young children', () => {
  const small = sampleBook();
  const books = catalogueOf({
    ...small,
    story: { ...small.story, audience: { minAge: 6 } },
  });

  function at(address: string, how: Service = {}) {
    window.location.hash = address;
    return app(service(how).opinions, { books });
  }
  const link = () => screen.queryByRole('link', { name: 'Opinioni dei lettori' });
  const forParents = () => screen.findByRole('heading', { level: 2, name: 'Per i genitori' });

  it('does not lead from an ending to the opinions', async () => {
    const { user } = at('#/book/sample');
    await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
    await user.type(screen.getByRole('textbox'), 'Ada');
    await user.click(button('Conferma'));

    await user.click(button('Esci'));

    expect(link()).toBeNull();
  });

  it('has them on its page, under a heading for the parents', async () => {
    at('#/book/sample');

    await forParents();

    expect(link()).toBeTruthy();
  });

  it('shows them to be read, with nothing to write in', async () => {
    at(OPINIONS, {
      reviews: { rating: { average: 5, count: 1 }, items: [review], next: null },
      posts: { items: [post], next: null },
    });

    await forParents();
    await screen.findByText(post.text);

    expect(screen.getByText(/Qui si possono solo leggere/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Scrivi|Rispondi/ })).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('invites nobody to write where there is nothing yet', async () => {
    at(OPINIONS);

    expect(await screen.findByText('Nessuna recensione.')).toBeTruthy();
    expect(screen.getByText('Nessun messaggio.')).toBeTruthy();
    expect(screen.queryByText(/scrivi la prima|comincia tu/)).toBeNull();
  });
});

describe('the page of the opinions', () => {
  it('takes the focus when gone to, names the book and leads back to it', async () => {
    window.location.hash = '#/book/sample';
    const { user } = app(service().opinions);

    await user.click(await screen.findByRole('link', { name: 'Opinioni dei lettori' }));

    const title = await screen.findByRole('heading', { level: 1 });
    expect(title.textContent).toContain('Opinioni');
    expect(document.activeElement).toBe(title);
    expect(document.title).toMatch(/^Opinioni/);
    expect(screen.getByRole('link', { name: 'Torna al libro' }).getAttribute('href')).toBe(
      '#/book/sample',
    );
  });

  it('asks to be the first where there is nothing', async () => {
    await opened();

    expect(await screen.findByText('Nessuna recensione ancora: scrivi la prima.')).toBeTruthy();
    expect(await screen.findByText('Nessuno ha ancora scritto: comincia tu.')).toBeTruthy();
  });

  it('shows the reviews with their stars and average, each text as a text', async () => {
    const { container } = await opened({
      reviews: { rating: { average: 3.5, count: 2 }, items: [review, spoiled], next: null },
    });

    expect(await screen.findByText(/3,5 su 5 · 2 recensioni/)).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Recensioni' });
    const [first] = within(list).getAllByRole('listitem');
    expect(first?.textContent).toContain('Zoë');
    expect(first?.textContent).toContain('5 su 5');
    expect(first?.textContent).toContain('<b>Bello</b> davvero: http://example.org');
    expect(first?.querySelector('time')?.getAttribute('datetime')).toBe('2026-12-30');
    // Neither markup nor a link comes of what a reader wrote.
    expect(container.querySelector('.said b, .said a')).toBeNull();
    expect(first?.querySelector('.said')?.getAttribute('dir')).toBe('auto');
  });

  it('keeps what gives the story away closed until it is opened', async () => {
    const { user } = await opened({
      reviews: { rating: { average: 2, count: 1 }, items: [spoiled], next: null },
    });

    const closed = (await screen.findByText('Il maggiordomo')).closest('details');
    expect(closed?.open).toBe(false);

    await user.click(screen.getByText('Rivela la trama: mostra'));

    expect(closed?.open).toBe(true);
  });

  it('shows the discussion with its replies under each post', async () => {
    await opened({ posts: { items: [post], next: null } });

    const replies = await screen.findByRole('list', { name: 'Risposte a Ada' });

    expect(replies.textContent).toContain('Io!');
    expect(screen.getByRole('list', { name: 'Discussione' }).textContent).toContain(
      'Chi ha trovato il segreto?',
    );
  });

  it('brings the older ones when asked', async () => {
    let page = 0;
    const opinions = createOpinions({
      base: new URL('https://bivio.test/api/'),
      fetcher: async (address) => {
        if (address.includes('/posts')) {
          return Response.json(noPosts);
        }
        if (address.endsWith('/ratings')) {
          return Response.json({ ratings: {} });
        }
        page += 1;
        return Response.json(
          page === 1
            ? { rating: { average: 5, count: 2 }, items: [review], next: 2 }
            : { rating: { average: 5, count: 2 }, items: [spoiled], next: null },
        );
      },
    });
    window.location.hash = OPINIONS;
    const { user } = app(opinions);

    await user.click(await screen.findByRole('button', { name: 'Mostra le precedenti' }));

    await screen.findByText('Il maggiordomo');
    expect(screen.getByText(/Bello/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mostra le precedenti' })).toBeNull();
  });

  it('says that it is loading, and then that it cannot, with another try', async () => {
    let broken = true;
    const { user } = await opened({ broken: () => broken });

    const retry = await screen.findByRole('button', { name: 'Riprova' });
    expect(screen.getByText('Non è stato possibile leggere le opinioni.')).toBeTruthy();
    broken = false;
    await user.click(retry);

    expect(await screen.findByText('Nessuna recensione ancora: scrivi la prima.')).toBeTruthy();
  });

  it('says that it needs the network, asks nothing without, and comes when it is back', async () => {
    network(false);
    const { asked } = await opened();

    expect(screen.getByText(/serve la rete/).textContent).toContain(
      'Il libro si legge anche senza',
    );
    expect(asked).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Scrivi una recensione' })).toBeNull();

    network(true);
    act(() => void window.dispatchEvent(new Event('online')));

    expect(await screen.findByText('Nessuna recensione ancora: scrivi la prima.')).toBeTruthy();
  });
});

/** Opens a form as a grown-up does: the question comes first, once a visit. */
async function openForm(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(await screen.findByRole('button', { name }));
  const yes = screen.queryByRole('button', { name: 'Sì' });
  if (yes) {
    await user.click(yes);
  }
}

describe('before writing', () => {
  const asked = () => screen.queryByRole('group', { name: 'Hai almeno 18 anni?' });

  async function pressed(name: string, how: Service = {}) {
    const rendered = await opened(how);
    await rendered.user.click(await screen.findByRole('button', { name }));
    return rendered;
  }

  it.each(['Scrivi una recensione', 'Scrivi un messaggio'])(
    'the age is asked, with the focus on the question and no form yet (%s)',
    async (name) => {
      await pressed(name);

      expect(document.activeElement).toBe(asked());
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(within(asked() as HTMLElement).getAllByRole('button')).toHaveLength(2);
    },
  );

  it('the form comes with a yes, which is not asked again in this visit', async () => {
    const { user } = await pressed('Scrivi una recensione');

    await user.click(button('Sì'));

    expect(asked()).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: '1 stella' }));
    await user.click(button('Scrivi un messaggio'));
    expect(asked()).toBeNull();
    expect(field('Testo')).toBeTruthy();
    // Nothing of it is left on the device.
    expect(Object.keys({ ...localStorage, ...sessionStorage }).join()).not.toMatch(/adult/i);
  });

  it('a no is answered kindly, with the way back, and nothing is sent', async () => {
    const { user, sent } = await pressed('Scrivi un messaggio');

    await user.click(button('No'));

    const answer = screen.getByRole('group', { name: /Le opinioni le scrive un adulto/ });
    expect(document.activeElement).toBe(answer);
    expect(answer.textContent).toContain('genitore');
    expect(within(answer).getByRole('link', { name: 'Torna al libro' }).getAttribute('href')).toBe(
      '#/book/sample',
    );
    expect(screen.queryByRole('textbox')).toBeNull();
    await user.click(within(answer).getByRole('button', { name: 'Chiudi' }));
    expect(document.activeElement).toBe(button('Scrivi un messaggio'));
    expect(sent).toEqual([]);
  });

  it('a no is not remembered: a grown-up at the same device answers for themselves', async () => {
    const { user } = await pressed('Scrivi un messaggio');
    await user.click(button('No'));

    await user.click(button('Scrivi una recensione'));

    expect(asked()).toBeTruthy();
  });

  it('asks again when the same button is pressed after a no', async () => {
    const { user } = await pressed('Scrivi un messaggio');
    await user.click(button('No'));

    await user.click(button('Scrivi un messaggio'));

    expect(document.activeElement).toBe(asked());
  });
});

describe('writing', () => {
  async function writing(name: string, how: Service = {}) {
    const rendered = await opened(how);
    await openForm(rendered.user, name);
    return rendered;
  }

  it('says first who keeps what, that it becomes public, and how to have it taken down', async () => {
    const { container } = await writing('Scrivi una recensione');

    const notice = container.querySelector('.before-writing')?.textContent ?? '';
    for (const said of [
      'saranno pubblici',
      'chiunque',
      'può anche non essere pubblicato',
      'letto',
      'autore',
      'Cloudflare',
      'Unione europea',
      '7 giorni',
      'nome',
      'lingua',
      'data',
      'dati personali',
      '18 anni',
    ]) {
      expect(notice, said).toContain(said);
    }
    expect(screen.getByRole('link', { name: 'mircoso@mircoso.com' }).getAttribute('href')).toBe(
      'mailto:mircoso@mircoso.com',
    );
    expect(
      screen.getByRole('link', { name: 'Chiedi di togliere un contributo' }).getAttribute('href'),
    ).toBe('https://github.com/mircoso/bivio-app/issues');
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: '1 stella' }));
  });

  it('sends a review with its stars, and says it will appear once read', async () => {
    const { user, sent } = await writing('Scrivi una recensione');
    expect(screen.getByRole('group', { name: 'Voto' })).toBeTruthy();

    await user.click(screen.getByRole('radio', { name: '4 stelle' }));
    await user.type(field('Testo'), 'Mi è piaciuto');
    await user.type(field('Nome da mostrare'), 'Zoë');
    await user.click(screen.getByRole('checkbox', { name: 'Rivela la trama' }));
    await user.click(button('Invia'));

    const status = await screen.findByText(/Ricevuto: comparirà dopo essere stato letto/);
    expect(status.closest('[role="status"]')).toBeTruthy();
    expect(document.activeElement).toBe(status.closest('[role="status"]'));
    expect(sent).toEqual([
      {
        kind: 'review',
        stars: 4,
        text: 'Mi è piaciuto',
        name: 'Zoë',
        language: 'it',
        spoiler: true,
        extra: '',
        adult: true,
      },
    ]);
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('never fills in the name the reader gave to a book', async () => {
    window.location.hash = '#/book/sample';
    const made = service();
    const { user } = app(made.opinions);
    await user.click(await screen.findByRole('button', { name: 'Comincia a leggere' }));
    await user.type(screen.getByRole('textbox'), 'Segretissimo');
    await user.click(button('Conferma'));
    await user.click(button('Esci'));
    await user.click(screen.getByRole('link', { name: 'Opinioni dei lettori' }));

    await openForm(user, 'Scrivi una recensione');

    expect(field('Nome da mostrare').value).toBe('');
    expect(field('Nome da mostrare').getAttribute('autocomplete')).toBe('off');
    await user.click(screen.getByRole('radio', { name: '1 stella' }));
    await user.type(field('Testo'), 'x');
    await user.type(field('Nome da mostrare'), 'Zed');
    await user.click(button('Invia'));
    expect(JSON.stringify(made.sent)).not.toContain('Segretissimo');
  });

  it('sends a post of the discussion, and a reply to one', async () => {
    const { user, sent } = await writing('Scrivi un messaggio', {
      posts: { items: [post], next: null },
    });
    expect(screen.queryByRole('radio')).toBeNull();
    await user.type(field('Testo'), 'Ciao');
    await user.type(field('Nome da mostrare'), 'Zed');
    await user.click(button('Invia'));
    await screen.findByText(/Ricevuto/);

    await user.click(button('Rispondi a Ada'));
    await user.type(field('Testo'), 'Anch’io');
    await user.type(field('Nome da mostrare'), 'Zed');
    await user.click(button('Invia'));

    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0]).toMatchObject({ kind: 'post', text: 'Ciao' });
    expect(sent[0]).not.toHaveProperty('parent');
    expect(sent[1]).toMatchObject({ kind: 'reply', parent: 7, text: 'Anch’io' });
    expect(sent[1]).not.toHaveProperty('stars');
  });

  it('keeps one form open, and gives the focus back to what opened it when given up', async () => {
    const { user } = await writing('Scrivi una recensione');

    await user.click(button('Scrivi un messaggio'));
    expect(screen.getAllByRole('textbox', { name: 'Testo' })).toHaveLength(1);
    expect(button('Scrivi un messaggio').getAttribute('aria-expanded')).toBe('true');
    expect(button('Scrivi una recensione').getAttribute('aria-expanded')).toBe('false');
    await user.click(button('Annulla'));

    expect(screen.queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(button('Scrivi un messaggio'));
  });

  it.each([
    [429, 'limited', 'Hai inviato molto in poco tempo'],
    [429, 'busy', 'Ci sono troppi messaggi in attesa'],
    [400, 'invalid', 'Controlla'],
    [400, 'name', 'è riservato'],
    [400, 'letters', 'lettere latine'],
    [503, 'paused', 'Per ora non si possono inviare'],
    [403, 'adult', 'almeno 18 anni'],
    [500, 'failed', 'Non è stato possibile inviare'],
  ])(
    'says why it was not taken (%i %s), and keeps what was written',
    async (status, error, said) => {
      const { user } = await writing('Scrivi un messaggio', {
        answer: () => Response.json({ error }, { status }),
      });
      await user.type(field('Testo'), 'Ciao');
      await user.type(field('Nome da mostrare'), 'Zed');

      await user.click(button('Invia'));

      expect((await screen.findByRole('alert')).textContent).toContain(said);
      expect(field('Testo').value).toBe('Ciao');
      expect(screen.queryByText(/Ricevuto/)).toBeNull();
    },
  );

  it('keeps what was written when the network goes, and says so', async () => {
    const { user, sent } = await writing('Scrivi un messaggio');
    await user.type(field('Testo'), 'Ciao');
    await user.type(field('Nome da mostrare'), 'Zed');
    network(false);
    act(() => void window.dispatchEvent(new Event('offline')));

    await user.click(button('Invia'));

    expect((await screen.findByRole('alert')).textContent).toContain('senza rete');
    expect(field('Testo').value).toBe('Ciao');
    expect(sent).toEqual([]);
  });

  it('does not send a text of spaces', async () => {
    const { user, sent } = await writing('Scrivi un messaggio');
    await user.type(field('Testo'), '   ');
    await user.type(field('Nome da mostrare'), 'Zed');

    await user.click(button('Invia'));

    expect((await screen.findByRole('alert')).textContent).toContain('Controlla');
    expect(sent).toEqual([]);
  });

  it('has a field no reader sees nor reaches, which a robot would fill', async () => {
    const { container } = await writing('Scrivi un messaggio');

    const trap = container.querySelector('input[name="extra"]') as HTMLInputElement;

    expect(trap.getAttribute('tabindex')).toBe('-1');
    expect(trap.getAttribute('aria-hidden')).toBe('true');
    expect(trap.getAttribute('autocomplete')).toBe('off');
    expect(trap.closest('.visually-hidden')).toBeTruthy();
  });
});

describe('the page about the app', () => {
  it('says who writes the opinions, and that it is their own word', async () => {
    window.location.hash = '#/about';
    app(service().opinions);

    await screen.findByRole('heading', { level: 1 });
    const text = screen.getByRole('main').textContent;
    expect(text).toContain('dichiara di avere almeno 18 anni');
    expect(text).toContain('non una verifica');
  });
});

describe('in English', () => {
  it('says it all in the language of the interface', async () => {
    window.location.hash = OPINIONS;
    const made = service();
    const { user } = app(made.opinions, { language: 'en' });

    await user.click(await screen.findByRole('button', { name: 'Write a review' }));
    await user.click(screen.getByRole('button', { name: 'Yes' }));

    expect(screen.getByText(/It is read before it appears/)).toBeTruthy();
    expect(screen.getByRole('radio', { name: '2 stars' })).toBeTruthy();
  });
});
