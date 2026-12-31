/** The moderation page, with a stand-in for its routes. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ManagedBook } from '../books/shared';
import type { Judged } from '../opinions/moderation';
import { cardOf } from '../testing/device';
import { uiLanguages } from '../i18n';
import { createModerationService } from './client';
import { Moderation } from './Moderation';
import { moderationTexts } from './texts';

const KEY = 'a-made-up-key-of-the-tests';
const CODE = '123456';

const review: Judged = {
  id: 3,
  book: 'glasshouse-night',
  kind: 'review',
  stars: 4,
  language: 'it',
  sent: '2026-12-30T08:15:00.000Z',
  name: 'Ada',
  text: '<img src=x onerror=alert(1)> bello',
  spoiler: false,
  likeAuthor: false,
};
const reply: Judged = {
  id: 5,
  book: review.book,
  kind: 'reply',
  language: 'it',
  sent: review.sent,
  spoiler: false,
  name: 'Zoë',
  text: 'Io\u200b!',
  unusual: 'U+00EB',
  likeAuthor: true,
  parent: { name: 'Bo', text: 'Chi lo sa?', shown: true },
};
const shown: Judged = { ...review, id: 1, kind: 'post', name: 'Eva', text: 'Ciao', spoiler: true };

const bookOf = (id: string, title: string, over: Partial<ManagedBook>): ManagedBook => ({
  id,
  state: 'waiting',
  card: { ...cardOf(id, `new-books/${id}/B00k.json`), texts: { it: { title } } },
  ...over,
});
const story = bookOf('la-serra', 'La serra', { state: 'public' });
const draft = bookOf('una-bozza', 'Una bozza', { draft: { ready: true } });
const rough = bookOf('da-finire', 'Da finire', { draft: { ready: false } });

type Sent = { method: string; path: string; body: unknown };

let open: boolean;
let pending: Judged[];
let published: Judged[];
let books: ManagedBook[];
let sent: Sent[];
/** What the app of the browser is told. */
let sessions: boolean[];
/** What the next request to an address is answered with instead. */
let instead: Record<string, () => Response | Promise<Response>>;

beforeEach(() => {
  open = false;
  pending = [review, reply];
  published = [shown];
  books = [story, draft, rough];
  sent = [];
  sessions = [];
  instead = {};
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

const error = (status: number, why: string) => Response.json({ error: why }, { status });

function respond(method: string, path: string, body: unknown): Response {
  if (path === 'session' && method === 'POST') {
    const { key, code } = body as { key: string; code: string };
    open = key === KEY && code === CODE;
    return open ? Response.json({ status: 'open' }) : error(401, 'credentials');
  }
  if (!open) {
    return error(404, 'unknown');
  }
  if (path === 'session') {
    open = false;
    return Response.json({ status: 'closed' });
  }
  if (path === 'pending' || path === 'published') {
    return Response.json({ items: path === 'pending' ? pending : published, more: false });
  }
  if (path === 'books') {
    return Response.json({ items: books });
  }
  if (path.startsWith('books/')) {
    const name = path.slice('books/'.length);
    const state = (body as { action: string }).action === 'publish' ? 'public' : 'waiting';
    if (books.find((book) => book.id === name)?.state === state) {
      return error(409, 'unchanged');
    }
    books = books.map((book) => (book.id === name ? { ...book, state } : book));
    return Response.json({ changed: [name] });
  }
  const id = Number(path.split('/')[1]);
  const { action, off } = body as { action: string; off?: boolean };
  const one = [...pending, ...published].find((item) => item.id === id);
  if (!one) {
    return error(409, 'unchanged');
  }
  if (action === 'spoiler') {
    const mark = (item: Judged) => (item.id === id ? { ...item, spoiler: !off } : item);
    [pending, published] = [pending.map(mark), published.map(mark)];
  } else {
    pending = pending.filter((item) => item.id !== id);
    published = published.filter((item) => item.id !== id);
    if (action === 'approve') {
      published = [one, ...published];
    }
  }
  return Response.json({ changed: [id] });
}

function show(language = 'it') {
  const service = createModerationService({
    base: new URL('https://bivio.test/api/moderation/'),
    fetcher: async (address, init = {}) => {
      const path = new URL(address).pathname.slice('/api/moderation/'.length);
      const method = init.method ?? 'GET';
      const body: unknown = init.body ? JSON.parse(String(init.body)) : undefined;
      sent.push({ method, path, body });
      const other = instead[`${method} ${path}`];
      return other ? other() : respond(method, path, body);
    },
  });
  const titleOf = (id: string) =>
    id === 'glasshouse-night' ? { title: 'La notte della serra', language: 'it' } : null;
  const user = userEvent.setup();
  render(
    <Moderation
      service={service}
      titleOf={titleOf}
      language={language}
      onSession={(one) => sessions.push(one)}
    />,
  );
  return user;
}

const changes = () => sent.filter(({ method }) => method !== 'GET');
const queue = () => screen.findByRole('list', { name: /In attesa/ });
/** Who wrote each of what waits, in the order it is on the page. */
const order = async () =>
  Array.from((await queue()).children, (one) => one.querySelector('.who bdi')?.textContent);
const latest = () => screen.findByRole('list', { name: /Pubblicate/ });
const button = (name: string, inside: HTMLElement = document.body) =>
  within(inside).getByRole('button', { name });

const keyField = () => screen.findByLabelText<HTMLInputElement>('Chiave');
const codeField = () => screen.getByLabelText<HTMLInputElement>('Codice dell’app');

async function signedIn() {
  open = true;
  const user = show();
  await queue();
  return user;
}

describe('the texts of the moderation page', () => {
  it('are there in every language of the interface, the same ones, none empty', () => {
    const keys = (document: object, prefix = ''): string[] =>
      Object.entries(document).flatMap(([name, value]) =>
        typeof value === 'object' ? keys(value as object, `${prefix}${name}.`) : [prefix + name],
      );
    expect(Object.keys(moderationTexts).sort()).toEqual(uiLanguages);
    const expected = keys(moderationTexts.en as object).sort();
    for (const [language, texts] of Object.entries(moderationTexts)) {
      expect(keys(texts).sort(), language).toEqual(expected);
      expect(JSON.stringify(texts), language).not.toContain('""');
    }
  });

  it('are in the language that is asked for', async () => {
    show('en');

    expect(await screen.findByRole('heading', { name: 'Moderation' })).toBeDefined();
    expect(document.documentElement.lang).toBe('en');
  });
});

describe('the way in', () => {
  it('asks for the key and the code together, and keeps them nowhere', async () => {
    const user = show();
    const key = await keyField();
    const code = codeField();
    expect(key.type).toBe('password');
    expect(code.type).toBe('text');
    expect(code.inputMode).toBe('numeric');
    expect(code.getAttribute('autocomplete')).toBe('one-time-code');
    expect([key.required, code.required]).toEqual([true, true]);

    await user.type(key, KEY);
    await user.type(code, `${CODE}{Enter}`);

    expect(await queue()).toBeDefined();
    expect(changes()).toEqual([
      { method: 'POST', path: 'session', body: { key: KEY, code: CODE } },
    ]);
    expect(screen.queryByLabelText('Chiave')).toBeNull();
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(KEY);
    expect(window.location.href).not.toContain(KEY);
    expect(screen.getByRole('heading', { level: 1 })).toBe(document.activeElement);
  });

  it('takes the code as the app shows it, in two halves', async () => {
    const user = show();
    await user.type(await keyField(), KEY);
    await user.type(codeField(), '123 456');

    expect(codeField().value).toBe('123 456');
    await user.keyboard('{Enter}');
    expect(changes()).toMatchObject([{ body: { code: '123 456' } }]);
  });

  it.each<[string, () => Response | Promise<Response>, RegExp]>([
    ['a wrong key or code', () => error(401, 'credentials'), /chiave o il codice/],
    ['too many attempts', () => error(429, 'limited'), /dieci minuti/],
    ['no moderation on the server', () => error(404, 'unknown'), /non è attiva/],
    ['a failure', () => new Response('no', { status: 500 }), /non risponde/],
    ['no network', () => Promise.reject(new TypeError('no network')), /non risponde/],
    ['a page in place of the service', () => new Response('<html>'), /non risponde/],
  ])('says what happened with %s, and lets try again', async (_case, response, words) => {
    instead['POST session'] = response;
    const user = show();
    await user.type(await keyField(), KEY);
    await user.type(codeField(), `${CODE}{Enter}`);

    expect((await screen.findByRole('alert')).textContent).toMatch(words);
    // The code is good once and for a short while: another is asked for, and the key stays.
    expect((await keyField()).value).toBe(KEY);
    expect(codeField().value).toBe('');
    expect(document.activeElement).toBe(codeField());

    instead = {};
    await user.type(codeField(), `${CODE}{Enter}`);
    expect(await queue()).toBeDefined();
  });

  it('brings whoever pressed the button back to the code, when it is refused', async () => {
    instead['POST session'] = () => error(401, 'credentials');
    const user = show();
    await user.type(await keyField(), KEY);
    await user.type(codeField(), CODE);
    await user.click(button('Entra'));

    await screen.findByRole('alert');
    expect(document.activeElement).toBe(codeField());
  });

  it('is not asked for while the session holds', async () => {
    await signedIn();

    expect(screen.queryByLabelText('Chiave')).toBeNull();
  });

  it('says that the lists cannot be had, and tries again', async () => {
    open = true;
    instead['GET pending'] = () => new Response('no', { status: 500 });
    const user = show();
    expect((await screen.findByRole('alert')).textContent).toMatch(/non risponde/);

    instead = {};
    await user.click(button('Riprova'));

    expect(await queue()).toBeDefined();
  });
});

describe('what waits', () => {
  it('is shown as the text it is, with all there is to judge it by', async () => {
    await signedIn();

    const [first, second] = (await queue()).children;

    expect(document.querySelector('img')).toBeNull();
    expect(first?.textContent).toContain('<img src=x onerror=alert(1)> bello');
    for (const words of ['Ada', 'Recensione', 'La notte della serra', '4 su 5', 'Italiano']) {
      expect(first?.textContent).toContain(words);
    }
    // What cannot be seen is said, and so is what a reply answers.
    expect(second?.textContent).toContain('Io<U+200B>!');
    expect(second?.textContent).toContain('Chi lo sa?');
    expect(second?.textContent).toContain('U+00EB');
    expect(second?.textContent).toMatch(/simile a un nome riservato/);
  });

  it('is named by its id when its book is not of this version', async () => {
    pending = [{ ...review, book: 'a-newer-book' }];
    await signedIn();

    expect((await queue()).textContent).toContain('a-newer-book');
  });

  it('is said to be nothing when there is nothing', async () => {
    [pending, published, open] = [[], [], true];
    show();

    expect(await screen.findByText('Non c’è niente in attesa.')).toBeDefined();
    expect(screen.getByText('Non c’è ancora niente di pubblicato.')).toBeDefined();
  });

  it('is published at once, and stays in its place with what became of it', async () => {
    const user = await signedIn();

    await user.click(button('Approva: Ada'));

    const outcome = await screen.findByText('Pubblicata.');
    expect(document.activeElement).toBe(outcome);
    expect(changes()).toEqual([{ method: 'POST', path: 'items/3', body: { action: 'approve' } }]);
    // Nothing has taken its place: the next one is where it was.
    expect(await order()).toEqual(['Ada', 'Zoë']);
    expect((await queue()).children[0]?.contains(outcome)).toBe(true);
    expect(screen.queryAllByRole('button', { name: /: Ada$/ })).toEqual([]);
    expect(sent.filter(({ method }) => method === 'GET')).toHaveLength(3);
  });

  it('goes among what is published when the lists are asked for again', async () => {
    const user = await signedIn();
    await user.click(button('Approva: Ada'));
    await screen.findByText('Pubblicata.');

    await user.click(button('Aggiorna'));

    await waitFor(async () => expect(await order()).toEqual(['Zoë']));
    expect((await latest()).textContent).toContain('Ada');
    expect(screen.queryByText('Pubblicata.')).toBeNull();
  });

  it('is refused only after a question in its place, whose safe answer comes first', async () => {
    const user = await signedIn();

    await user.click(button('Rifiuta: Ada'));
    const question = screen.getByRole('group', { name: 'Rifiutare?' });
    expect((await queue()).children[0]?.contains(question)).toBe(true);
    expect(question.textContent).toMatch(/cancellati/);
    const [safe] = within(question).getAllByRole('button');
    expect(safe?.textContent).toBe('Annulla');
    expect(document.activeElement).toBe(safe);
    await user.click(button('Annulla', question));
    expect(screen.queryByRole('group')).toBeNull();
    expect(document.activeElement).toBe(button('Rifiuta: Ada'));
    await user.click(button('Rifiuta: Ada'));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('group')).toBeNull();
    expect(changes()).toEqual([]);

    await user.click(button('Rifiuta: Ada'));
    await user.click(button('Rifiuta', screen.getByRole('group')));

    expect(document.activeElement).toBe(await screen.findByText('Rifiutata e cancellata.'));
    expect(screen.queryByRole('group')).toBeNull();
    expect(changes()).toEqual([{ method: 'POST', path: 'items/3', body: { action: 'reject' } }]);
    expect(await order()).toEqual(['Ada', 'Zoë']);
  });

  it('is not decided by the second press of a pair', async () => {
    await signedIn();

    for (const name of ['Approva: Ada', 'Segna come spoiler: Ada', 'Rifiuta: Ada']) {
      fireEvent.click(button(name), { detail: 2 });
    }
    expect(screen.queryByRole('group')).toBeNull();
    fireEvent.click(button('Rifiuta: Ada'), { detail: 1 });
    fireEvent.click(button('Rifiuta', screen.getByRole('group')), { detail: 2 });

    expect(changes()).toEqual([]);
    expect(screen.getByRole('group')).toBeDefined();
  });

  it('is marked as giving the story away, and the mark is taken back', async () => {
    const user = await signedIn();

    const mark = button('Segna come spoiler: Ada');
    await user.click(mark);
    const back = await screen.findByRole('button', { name: 'Non è uno spoiler: Ada' });
    // The same button: the focus stays on it.
    expect(document.activeElement).toBe(back);
    await user.click(back);
    await screen.findByRole('button', { name: 'Segna come spoiler: Ada' });

    expect(changes().map(({ body }) => body)).toEqual([
      { action: 'spoiler' },
      { action: 'spoiler', off: true },
    ]);
  });

  it('cannot be published when it answers what is no longer shown', async () => {
    pending = [{ ...reply, parent: { name: '', text: '', shown: false } }];
    await signedIn();

    expect(screen.queryByRole('button', { name: /^Approva/ })).toBeNull();
    expect((await queue()).textContent).toMatch(/non è pubblicato/);
    expect(button('Rifiuta: Zoë')).toBeDefined();
  });

  it('is asked for once however many times it is pressed, and does not hold up the others', async () => {
    const user = await signedIn();
    let answer: (response: Response) => void = () => undefined;
    instead['POST items/3'] = () => new Promise((resolve) => (answer = resolve));

    await user.click(button('Approva: Ada'));
    await user.click(button('Approva: Ada'));
    await user.click(button('Segna come spoiler: Ada'));
    await user.click(button('Approva: Zoë'));

    expect(changes().map(({ path }) => path)).toEqual(['items/3', 'items/5']);
    const other = await screen.findByText('Pubblicata.');
    answer(Response.json({ changed: [3] }));
    await waitFor(() => expect(screen.getAllByText('Pubblicata.')).toHaveLength(2));
    // What was being done meanwhile keeps the focus.
    expect(document.activeElement).toBe(other);
  });

  it('is gone from the page as soon as the lists are asked for again', async () => {
    const user = await signedIn();
    let answer: () => void = () => undefined;
    instead['GET pending'] = () =>
      new Promise((resolve) => (answer = () => resolve(respond('GET', 'pending', undefined))));

    await user.click(button('Aggiorna'));

    // Nothing can be aimed at while what is there is about to change.
    expect(screen.queryByRole('list')).toBeNull();
    answer();
    expect(await queue()).toBeDefined();
  });

  it('is asked for again only when what is being done is done', async () => {
    const user = await signedIn();
    let answer: () => void = () => undefined;
    const change = { action: 'approve' };
    instead['POST items/3'] = () =>
      new Promise((resolve) => (answer = () => resolve(respond('POST', 'items/3', change))));
    await user.click(button('Approva: Ada'));
    const before = sent.length;

    await user.click(button('Aggiorna'));

    expect(sent).toHaveLength(before);
    answer();
    await waitFor(async () => expect(await order()).toEqual(['Zoë']));
    expect(button('Togli dal sito: Ada')).toBeDefined();
  });
});

describe('what is published', () => {
  it('is taken down only after a question that speaks of the replies', async () => {
    const user = await signedIn();

    await user.click(button('Togli dal sito: Eva'));
    const question = screen.getByRole('group', { name: 'Togliere dal sito?' });
    expect(question.textContent).toMatch(/risposte/);
    await user.click(button('Togli dal sito', question));

    expect(await screen.findByText('Tolta dal sito e cancellata.')).toBeDefined();
    expect(changes()).toEqual([{ method: 'POST', path: 'items/1', body: { action: 'remove' } }]);
  });

  it('takes its replies with it, wherever they are listed', async () => {
    const user = await signedIn();
    instead['POST items/1'] = () => Response.json({ changed: [1, 5] });

    await user.click(button('Togli dal sito: Eva'));
    await user.click(button('Togli dal sito', screen.getByRole('group')));

    await waitFor(() =>
      expect(screen.getAllByText('Tolta dal sito e cancellata.')).toHaveLength(2),
    );
    expect(screen.queryAllByRole('button', { name: /: Zoë$/ })).toEqual([]);
    expect(button('Approva: Ada')).toBeDefined();
    expect((await latest()).contains(document.activeElement)).toBe(true);
  });

  it('is neither published again nor refused', async () => {
    await signedIn();

    const names = within(await latest())
      .getAllByRole('button')
      .map((one) => one.getAttribute('aria-label'));
    expect(names).toEqual(['Non è uno spoiler: Eva', 'Togli dal sito: Eva']);
  });
});

describe('an action that is not done', () => {
  it('because it was already dealt with: it says so in its place, and how to see how things are', async () => {
    const user = await signedIn();
    instead['POST items/3'] = () => {
      pending = [reply];
      return error(409, 'unchanged');
    };

    await user.click(button('Approva: Ada'));

    expect((await screen.findByRole('alert')).textContent).toMatch(/Aggiorna/);
    expect((await queue()).children[0]?.textContent).toContain('Non è cambiato niente');
    expect(await order()).toEqual(['Ada', 'Zoë']);
    expect(screen.queryAllByRole('button', { name: /: Ada$/ })).toEqual([]);
  });

  it('because the server does not answer: everything stays as it was', async () => {
    const user = await signedIn();
    instead['POST items/3'] = () => Promise.reject(new TypeError('no network'));

    await user.click(button('Approva: Ada'));

    expect((await screen.findByRole('alert')).textContent).toMatch(/non risponde/);
    expect(document.activeElement).toBe(button('Approva: Ada'));
    instead = {};
    await user.click(button('Approva: Ada'));
    expect(await screen.findByText('Pubblicata.')).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('because the server does not answer: the question before erasing is still there', async () => {
    const user = await signedIn();
    instead['POST items/3'] = () => new Response('no', { status: 500 });

    await user.click(button('Rifiuta: Ada'));
    await user.click(button('Rifiuta', screen.getByRole('group')));

    expect((await screen.findByRole('alert')).textContent).toMatch(/non risponde/);
    expect(document.activeElement).toBe(button('Rifiuta', screen.getByRole('group')));
  });

  it('is not told of once its lists are gone', async () => {
    const user = await signedIn();
    let answer: (response: Response) => void = () => undefined;
    instead['POST items/3'] = () => new Promise((resolve) => (answer = resolve));
    await user.click(button('Approva: Ada'));

    await user.click(button('Esci'));
    await screen.findByText('Sei uscito.');
    answer(error(404, 'unknown'));
    // Asked after it, and answered: that answer has long been heard.
    await user.type(await keyField(), 'x');
    await user.type(codeField(), 'x{Enter}');
    await screen.findByRole('alert');

    expect(screen.getByText('Sei uscito.')).toBeDefined();
  });

  it('because the session is over: the key is asked for again', async () => {
    const user = await signedIn();
    open = false;

    await user.click(button('Approva: Ada'));

    expect(await screen.findByLabelText('Chiave')).toBeDefined();
    expect(screen.getByText(/sessione è finita/)).toBeDefined();
    expect(screen.queryByRole('list')).toBeNull();
  });
});

describe('the way out', () => {
  it('ends the session, and nothing read stays on the page', async () => {
    const user = await signedIn();

    await user.click(button('Esci'));

    expect(await screen.findByLabelText('Chiave')).toBeDefined();
    expect(screen.getByText('Sei uscito.')).toBeDefined();
    expect(changes()).toEqual([{ method: 'DELETE', path: 'session', body: undefined }]);
    expect(document.body.textContent).not.toContain('Ada');
  });

  it('says that the session goes on when it could not be ended, and tries to end it again', async () => {
    const user = await signedIn();
    instead['DELETE session'] = () => Promise.reject(new TypeError('no network'));

    await user.click(button('Esci'));

    expect((await screen.findByRole('alert')).textContent).toMatch(/ancora aperta/);
    // What it says would move the entries: they go.
    expect(screen.queryByRole('list')).toBeNull();
    await user.click(button('Riprova'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/ancora aperta/);
    expect(document.activeElement).toBe(button('Riprova'));
    expect(changes()).toHaveLength(2);
    expect(sent.filter(({ method }) => method === 'GET')).toHaveLength(3);

    instead = {};
    await user.click(button('Riprova'));
    expect(await screen.findByText('Sei uscito.')).toBeDefined();
    expect(await keyField()).toBeDefined();
  });

  it('goes back to the lists when it could not be ended, if they are asked for', async () => {
    const user = await signedIn();
    instead['DELETE session'] = () => new Response('no', { status: 500 });
    await user.click(button('Esci'));
    await screen.findByRole('alert');

    await user.click(button('Aggiorna'));

    expect(await queue()).toBeDefined();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not say that it is loading while it is leaving', async () => {
    const user = await signedIn();
    instead['DELETE session'] = () => Promise.reject(new TypeError('no network'));
    await user.click(button('Esci'));
    await screen.findByRole('alert');
    let answer: (response: Response) => void = () => undefined;
    instead['DELETE session'] = () => new Promise((resolve) => (answer = resolve));

    await user.click(button('Riprova'));

    expect(screen.getByText('Chiudo la sessione')).toBeDefined();
    expect(screen.queryByText('Carico le opinioni')).toBeNull();
    answer(Response.json({ status: 'closed' }));
    expect(await screen.findByText('Sei uscito.')).toBeDefined();
  });
});

describe('the books', () => {
  const shelf = () => screen.findByRole('list', { name: 'Libri' });
  const book = (title: string) =>
    screen.getByText(title, { selector: '.who bdi' }).closest('li') as HTMLElement;
  const status = (title: string) => within(book(title)).getByRole('status').textContent;
  const question = (title: string) => within(book(title)).getByRole('group');

  it('are listed with those to decide on first, each with what can be done of it', async () => {
    await signedIn();

    const entries = Array.from((await shelf()).children, (one) => [
      one.querySelector('.who')?.textContent,
      within(one as HTMLElement)
        .queryAllByRole('button')
        .map(({ textContent }) => textContent),
    ]);
    expect(entries).toEqual([
      ['Una bozza', ['Pubblica']],
      ['Da finire', []],
      ['La serra', ['Ritira']],
    ]);
    expect(within(book('Da finire')).getByText(/Non supera il controllo/)).toBeTruthy();
    expect(within(book('Una bozza')).getByRole('link').getAttribute('href')).toBe(
      './#/book/una-bozza',
    );
  });

  it('are published only after a question, and stay in their place', async () => {
    const user = await signedIn();
    await user.click(button('Pubblica: Una bozza'));
    expect(document.activeElement).toBe(button('Annulla', question('Una bozza')));
    expect(changes()).toEqual([]);

    await user.click(button('Pubblica', question('Una bozza')));

    await waitFor(() => expect(status('Una bozza')).toBe('Pubblicato: ora lo vedono tutti.'));
    expect(changes()).toEqual([
      { method: 'POST', path: 'books/una-bozza', body: { action: 'publish' } },
    ]);
    expect((await shelf()).firstElementChild).toBe(book('Una bozza'));
    // The app, which may be open in another window, is told again.
    expect(sessions).toEqual([true, true]);
  });

  it('are left as they are when the question is not answered', async () => {
    const user = await signedIn();
    await user.click(button('Ritira: La serra'));
    await user.keyboard('{Escape}');

    expect(document.activeElement).toBe(button('Ritira: La serra'));
    expect(changes()).toEqual([]);
  });

  it('are withdrawn knowing that the files of one of the app stay for a while', async () => {
    books = [story, { ...draft, state: 'public' }];
    const user = await signedIn();
    await user.click(button('Ritira: La serra'));
    expect(question('La serra').textContent).toMatch(/restano leggibili a chi ne conosce/);
    await user.click(button('Ritira: Una bozza'));
    expect(question('Una bozza').textContent).not.toMatch(/indirizzo/);

    await user.click(button('Ritira', question('La serra')));

    await waitFor(() => expect(status('La serra')).toMatch(/^Ritirato dalla libreria/));
    expect(changes()).toEqual([
      { method: 'POST', path: 'books/la-serra', body: { action: 'withdraw' } },
    ]);
  });

  it('say what is left to do by hand with their folder', async () => {
    books = [
      { ...story, state: 'waiting' },
      { ...draft, state: 'public', changed: '2026-12-31T10:00:00.000Z' },
    ];
    await signedIn();

    expect(within(book('La serra')).getByText(/Spostala in drafts/)).toBeTruthy();
    expect(within(book('Una bozza')).getByText(/Spostala in stories/)).toBeTruthy();
    expect(within(book('Una bozza')).getByText(/31 dic 2026/)).toBeTruthy();
  });

  it('say that nothing has changed when another window was first', async () => {
    const user = await signedIn();
    books = books.map((one) => ({ ...one, state: 'public' }));
    await user.click(button('Pubblica: Una bozza'));
    await user.click(button('Pubblica', question('Una bozza')));

    expect((await within(book('Una bozza')).findByRole('alert')).textContent).toMatch(
      /Non è cambiato niente/,
    );
  });

  it('give their title to the opinions on them that the app cannot name', async () => {
    pending = [{ ...review, book: 'una-bozza' }];
    await signedIn();

    expect(within(await queue()).getByText('Una bozza')).toBeTruthy();
  });

  it('are no longer asked for by the app once the session is over', async () => {
    const user = await signedIn();
    await user.click(button('Esci'));

    await waitFor(() => expect(sessions.at(-1)).toBe(false));
  });
});
