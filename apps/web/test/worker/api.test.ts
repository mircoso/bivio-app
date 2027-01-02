// @vitest-environment node
/** The routes of the opinions, on a real database made by the migrations. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostsPage, Ratings, ReviewsPage } from '../../src/opinions/contract';
import { createApi } from '../../worker/api';
import { createBooks } from '../../worker/books';
import type { Env } from '../../worker/env';
import { memoryDatabase } from './database';
import { draftOf, indexOf } from './index-of';

const HOST = 'https://bivio.test';
const BOOK = 'glasshouse-night';
const OTHER = 'town-walk';
/** For young children: the build says it takes nothing. */
const SMALL = 'acorn-hunt';
/** Drafts: one that waits, and one that is published in some tests. */
const WAITING = 'attic-light';
const NEW = 'river-door';
const SOURCE = '203.0.113.7';

let database: ReturnType<typeof memoryDatabase>;
let env: Env;
let api: ReturnType<typeof createApi>;
let now: number;
let asked: string[];

beforeEach(() => {
  database = memoryDatabase();
  asked = [];
  env = {
    DB: database.DB,
    ASSETS: {
      fetch: async (request) => {
        asked.push(new URL(request.url).pathname);
        return Response.json(
          indexOf({ [BOOK]: true, [OTHER]: true, [SMALL]: false }, draftOf(WAITING), draftOf(NEW)),
        );
      },
    },
  };
  now = Date.parse('2026-12-30T10:00:00Z');
  const clock = () => now;
  api = createApi({ now: clock, books: createBooks(clock) });
});

const get = (path: string, init?: RequestInit) => api(new Request(`${HOST}${path}`, init), env);
const read = async <T>(path: string): Promise<T> => (await get(path)).json() as Promise<T>;
const reviews = (book = BOOK, query = '') =>
  read<ReviewsPage>(`/api/books/${book}/reviews${query}`);
const posts = (book = BOOK, query = '') => read<PostsPage>(`/api/books/${book}/posts${query}`);

const review = {
  kind: 'review',
  stars: 4,
  text: 'Bello.',
  name: 'Ada',
  language: 'it',
  adult: true,
};
const post = {
  kind: 'post',
  text: 'Chi ha trovato il segreto?',
  name: 'Ada',
  language: 'it',
  adult: true,
};

interface Sent {
  book?: string;
  source?: string | null;
  headers?: Record<string, string>;
  raw?: BodyInit;
}

function send(body: unknown, { book = BOOK, source = SOURCE, headers = {}, raw }: Sent = {}) {
  return get(`/api/books/${book}/opinions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: HOST,
      ...(source === null ? {} : { 'cf-connecting-ip': source }),
      ...headers,
    },
    body: raw ?? JSON.stringify(body),
    ...(raw instanceof ReadableStream ? { duplex: 'half' } : {}),
  } as RequestInit);
}

const rows = () =>
  database.sqlite.prepare('SELECT * FROM opinions ORDER BY id').all() as Record<string, unknown>[];

/** Puts a contribution straight into the database, approved unless said otherwise. */
function stored(over: Record<string, string | number | null> = {}): number {
  const row = {
    book_id: BOOK,
    kind: 'review',
    parent_id: null,
    stars: 4,
    text: 'Bello.',
    name: 'Ada',
    language: 'it',
    spoiler: 0,
    status: 'approved',
    created_at: '2026-12-01T08:00:00.000Z',
    ...over,
  };
  const columns = Object.keys(row);
  const added = database.sqlite
    .prepare(`INSERT INTO opinions (${columns.join()}) VALUES (${columns.map(() => '?').join()})`)
    .run(...Object.values(row));
  return Number(added.lastInsertRowid);
}
const storedPost = (over: Record<string, string | number | null> = {}) =>
  stored({ kind: 'post', stars: null, ...over });
const storedReply = (parent: number, over: Record<string, string | number | null> = {}) =>
  stored({ kind: 'reply', stars: null, parent_id: parent, ...over });

async function refused(response: Response, status: number, error: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error });
}

describe('every answer', () => {
  it.each([
    ['a list', () => get(`/api/books/${BOOK}/reviews`)],
    ['a submission', () => send(review)],
    ['an error', () => get('/api/nothing')],
  ])('to %s is kept by nobody and opened to no other site', async (_case, ask) => {
    const { headers } = await ask();

    expect(Object.fromEntries(headers)).toMatchObject({
      'cache-control': 'no-store',
      'content-type': 'application/json; charset=utf-8',
      'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
      'cross-origin-resource-policy': 'same-origin',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
    });
    expect([...headers.keys()].filter((name) => name.startsWith('access-control'))).toEqual([]);
  });
});

describe('a submission', () => {
  it('is kept to be read first, and shown to nobody', async () => {
    const response = await send({ ...review, spoiler: true });

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ status: 'received' });
    expect(rows()).toEqual([
      {
        id: 1,
        book_id: BOOK,
        kind: 'review',
        parent_id: null,
        stars: 4,
        text: 'Bello.',
        name: 'Ada',
        language: 'it',
        spoiler: 1,
        status: 'pending',
        created_at: '2026-12-30T10:00:00.000Z',
      },
    ]);
    expect(await reviews()).toEqual({ rating: null, items: [], next: null, paused: false });
  });

  // A declaration, not a check: asked of every request, whatever page or program sends it.
  it.each([
    ['nothing of it', undefined],
    ['that it is not so', false],
  ])('is refused when it says %s about being of age', async (_case, adult) => {
    for (const body of [review, post]) {
      await refused(await send({ ...body, adult }), 403, 'adult');
    }
    expect(rows()).toEqual([]);
  });

  it('keeps nothing of where it came from', async () => {
    await send(review, {
      headers: { 'user-agent': 'Browser/1.0', 'x-forwarded-for': SOURCE, cookie: 'id=abc' },
    });

    const kept = JSON.stringify(rows());
    for (const trace of [SOURCE, 'Browser/1.0', 'abc']) {
      expect(kept).not.toContain(trace);
    }
  });

  it('takes a text with the marks of a query as a text', async () => {
    const text = '\'); DROP TABLE opinions; -- " OR 1=1';

    expect((await send({ ...post, text })).status).toBe(202);

    expect(rows()).toMatchObject([{ text, status: 'pending' }]);
  });

  it('is dropped, as if taken, when the field no reader sees is filled', async () => {
    const response = await send({ ...review, extra: 'http://spam.example' });

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ status: 'received' });
    expect(rows()).toEqual([]);
  });

  it.each<[string, Sent & { body?: unknown }, number, string]>([
    ['from another site', { headers: { origin: 'https://evil.example' } }, 403, 'origin'],
    ['from an unnamed one', { headers: { origin: 'null' } }, 403, 'origin'],
    ['made across sites', { headers: { 'sec-fetch-site': 'cross-site' } }, 403, 'origin'],
    ['as plain text', { headers: { 'content-type': 'text/plain' } }, 415, 'type'],
    [
      'as a form',
      { headers: { 'content-type': 'application/x-www-form-urlencoded' }, raw: 'kind=post' },
      415,
      'type',
    ],
    ['as broken JSON', { raw: '{"kind": "post",' }, 400, 'invalid'],
    ['as nothing', { raw: '' }, 400, 'invalid'],
    ['with a field missing', { body: { ...review, name: undefined } }, 400, 'invalid'],
    ['with a huge body', { raw: `{"text":"${'a'.repeat(20_000)}"}` }, 413, 'large'],
    ['for an unknown book', { book: 'nope' }, 404, 'unknown'],
    ['for a book by a path', { book: '..%2F..%2Fsecrets' }, 404, 'unknown'],
    ['for a book by a query', { book: "a'%20OR%201=1--" }, 404, 'unknown'],
  ])('%s is refused', async (_case, { body = review, ...how }, status, error) => {
    await refused(await send(body, how), status, error);
    expect(rows()).toEqual([]);
  });

  it('with a body that does not say its length is cut off at the limit', async () => {
    let pulled = 0;
    const endless = new ReadableStream({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new TextEncoder().encode('a'.repeat(1024)));
        if (pulled > 1000) {
          controller.close();
        }
      },
    });

    await refused(await send(undefined, { raw: endless }), 413, 'large');

    expect(pulled).toBeLessThan(100);
  });

  it('accepts JSON that says its character set', async () => {
    const response = await send(review, {
      headers: { 'content-type': 'application/json; charset=utf-8' },
    });

    expect(response.status).toBe(202);
  });
});

describe('a reply', () => {
  const reply = (parent: number) => ({ ...post, kind: 'reply', parent });

  it('answers an approved post of the same book', async () => {
    const parent = storedPost();

    expect((await send(reply(parent))).status).toBe(202);

    expect(rows().at(-1)).toMatchObject({ kind: 'reply', parent_id: parent, status: 'pending' });
  });

  it.each<[string, () => number]>([
    ['nothing', () => 999],
    ['a post not yet approved', () => storedPost({ status: 'pending' })],
    ['a post refused', () => storedPost({ status: 'rejected' })],
    ['a post taken down', () => storedPost({ status: 'removed' })],
    ['a post of another book', () => storedPost({ book_id: OTHER })],
    ['a review', () => stored()],
    ['a reply', () => storedReply(storedPost())],
  ])('to %s is refused', async (_case, parent) => {
    const id = parent();
    const before = rows().length;

    await refused(await send(reply(id)), 409, 'parent');

    expect(rows()).toHaveLength(before);
  });
});

describe('too many submissions', () => {
  const statuses = async (count: number, how: (index: number) => Sent = () => ({})) => {
    const seen = [];
    for (let index = 0; index < count; index += 1) {
      seen.push((await send(post, how(index))).status);
    }
    return seen;
  };

  it('from one source are refused for ten minutes, and then taken again', async () => {
    expect(await statuses(7)).toEqual([202, 202, 202, 202, 202, 429, 429]);
    const response = await send(post);
    await refused(response.clone(), 429, 'limited');
    expect(response.headers.get('retry-after')).toBe('600');
    // Another reader is not held back.
    expect((await send(post, { source: '198.51.100.1' })).status).toBe(202);

    now += 10 * 60 * 1000 + 1;

    expect((await send(post)).status).toBe(202);
    expect(rows()).toHaveLength(7);
  });

  it('are counted by the limit the configuration gives', async () => {
    env.SUBMISSIONS_PER_SOURCE = '2';

    expect(await statuses(3)).toEqual([202, 202, 429]);
  });

  it.each<[string, unknown, Sent]>([
    ['not valid', { ...post, name: '' }, {}],
    ['too large', post, { raw: 'a'.repeat(20_000) }],
    ['of another type', post, { headers: { 'content-type': 'text/plain' } }],
    ['for no book', post, { book: 'nope' }],
    ['caught by the hidden field', { ...post, extra: 'x' }, {}],
  ])('count also what is %s', async (_case, body, how) => {
    for (let index = 0; index < 5; index += 1) {
      await send(body, how);
    }

    await refused(await send(post), 429, 'limited');
  });

  it('do not count what the page of another site makes a browser send', async () => {
    for (let index = 0; index < 8; index += 1) {
      await send(post, { headers: { origin: 'https://elsewhere.example' } });
    }

    expect((await send(post)).status).toBe(202);
  });

  it('from addresses of one /64 are those of one source', async () => {
    const seen = await statuses(6, (index) => ({ source: `2001:db8:aa:bb01::${index + 1}` }));

    expect(seen).toEqual([202, 202, 202, 202, 202, 429]);
    // Another /64 is another reader.
    expect((await send(post, { source: '2001:db8:aa:bb02::1' })).status).toBe(202);
    expect(JSON.stringify(rows())).not.toContain('2001:db8');
  });

  it('from the many /64s of one /56 are bounded too', async () => {
    const seen = await statuses(12, (index) => ({ source: `2001:db8:aa:bb${10 + index}::1` }));

    expect(seen).toEqual([...Array<number>(10).fill(202), 429, 429]);
    expect((await send(post, { source: '2001:db8:aa:cc00::1' })).status).toBe(202);
  });

  it('from an IPv4 address are one source when it comes mapped into IPv6', async () => {
    await statuses(5, () => ({ source: '198.51.100.7' }));

    await refused(await send(post, { source: '::ffff:198.51.100.7' }), 429, 'limited');
  });

  it('from what is no address share one turn of five', async () => {
    const headers = ['', 'garbage', null, '1.2.3', '1::2::3', 'other'];

    const seen = await statuses(6, (index) => ({ source: headers[index] as string | null }));

    expect(seen).toEqual([202, 202, 202, 202, 202, 429]);
    expect((await send(post)).status).toBe(202);
  });

  it('are still counted after the salt of the counting has changed', async () => {
    await send(post);
    now += 8 * 60 * 1000;
    await statuses(4);
    const salts = vi.spyOn(crypto, 'randomUUID');

    // The first is forgotten; the other four are not, under the new salt either.
    now += 2 * 60 * 1000 + 1;

    expect(await statuses(2)).toEqual([202, 429]);
    expect(salts).toHaveBeenCalledTimes(1);
    salts.mockRestore();
  });

  it('from many sources are refused once too many wait to be read', async () => {
    for (let index = 0; index < 500; index += 1) {
      storedPost({ status: 'pending' });
    }

    await refused(await send(post), 429, 'busy');
    // What waits keeps nobody from reading.
    expect((await get(`/api/books/${BOOK}/reviews`)).status).toBe(200);
    expect((await get(`/api/books/${BOOK}/posts`)).status).toBe(200);
    expect((await get('/api/ratings')).status).toBe(200);
  });

  it('from many sources are refused once too many came within the hour', async () => {
    expect(await statuses(61, (index) => ({ source: `198.51.100.${index}` }))).toEqual([
      ...Array<number>(60).fill(202),
      429,
    ]);

    now += 60 * 60 * 1000 + 1;

    expect((await send(post, { source: '192.0.2.1' })).status).toBe(202);
  });
});

describe('the reviews of a book', () => {
  it('are the approved ones, newest first, with their stars and nothing more', async () => {
    const first = stored({ stars: 5, text: 'Primo', spoiler: 1 });
    stored({ status: 'pending', stars: 1, text: 'In attesa' });
    stored({ status: 'rejected', stars: 1, text: '' });
    stored({ status: 'removed', stars: 1, text: '' });
    stored({ book_id: OTHER, stars: 1, text: 'Altro libro' });
    storedPost({ text: 'Non è una recensione' });
    const last = stored({ stars: 4, text: 'Ultimo', created_at: '2026-12-02T23:59:59.000Z' });

    expect(await reviews()).toEqual({
      rating: { average: 4.5, count: 2 },
      items: [
        {
          id: last,
          name: 'Ada',
          text: 'Ultimo',
          stars: 4,
          language: 'it',
          spoiler: false,
          date: '2026-12-02',
        },
        {
          id: first,
          name: 'Ada',
          text: 'Primo',
          stars: 5,
          language: 'it',
          spoiler: true,
          date: '2026-12-01',
        },
      ],
      next: null,
      paused: false,
    });
  });

  it('come twenty at a time, the average being of them all', async () => {
    for (let index = 0; index < 25; index += 1) {
      stored({ text: `n${index}`, stars: index < 5 ? 1 : 5 });
    }

    const newest = await reviews();
    const oldest = await reviews(BOOK, `?before=${newest.next}`);

    expect(newest.items.map(({ text }) => text)).toEqual(
      Array.from({ length: 20 }, (_, index) => `n${24 - index}`),
    );
    expect(oldest.items.map(({ text }) => text)).toEqual(['n4', 'n3', 'n2', 'n1', 'n0']);
    expect(oldest.next).toBeNull();
    expect(oldest.rating).toEqual({ average: 4.2, count: 25 });
  });

  it.each(['?before=abc', '?before=-1', '?before=1%20OR%201=1', '?before=1.5'])(
    'refuse to start from %s',
    async (query) => {
      await refused(await get(`/api/books/${BOOK}/reviews${query}`), 400, 'invalid');
    },
  );
});

describe('the discussion of a book', () => {
  it('is the approved posts, newest first, each with its approved replies in turn', async () => {
    const older = storedPost({ text: 'Primo' });
    const hidden = storedPost({ status: 'pending', text: 'In attesa' });
    const newer = storedPost({ text: 'Secondo' });
    const one = storedReply(older, { text: 'Uno' });
    storedReply(older, { status: 'pending', text: 'Non ancora' });
    const two = storedReply(older, { text: 'Due', spoiler: 1 });
    storedReply(hidden, { text: 'Sotto un post nascosto' });
    stored({ text: 'Una recensione' });

    const found = await posts();

    expect(found.items.map(({ id }) => id)).toEqual([newer, older]);
    expect(found.items[0]?.replies).toEqual([]);
    expect(found.items[1]?.replies).toEqual([
      { id: one, name: 'Ada', text: 'Uno', language: 'it', spoiler: false, date: '2026-12-01' },
      { id: two, name: 'Ada', text: 'Due', language: 'it', spoiler: true, date: '2026-12-01' },
    ]);
    expect(found.next).toBeNull();
    expect(JSON.stringify(found)).not.toMatch(/In attesa|Non ancora|nascosto|recensione/);
  });

  it('comes twenty posts at a time', async () => {
    for (let index = 0; index < 21; index += 1) {
      storedPost();
    }

    const newest = await posts();

    expect(newest.items).toHaveLength(20);
    expect((await posts(BOOK, `?before=${newest.next}`)).items).toHaveLength(1);
  });
});

describe('the averages of the books', () => {
  it('are of the approved reviews of each', async () => {
    stored({ stars: 5 });
    stored({ stars: 2 });
    stored({ stars: 2 });
    stored({ book_id: OTHER, stars: 3 });
    stored({ book_id: OTHER, stars: 1, status: 'pending' });
    storedPost();

    expect(await read<Ratings>('/api/ratings')).toEqual({
      ratings: { [BOOK]: { average: 3, count: 3 }, [OTHER]: { average: 3, count: 1 } },
    });
  });
});

describe('the addresses', () => {
  it.each([
    '/api',
    '/api/',
    '/api/opinions',
    '/api/ratings/',
    `/api/books/${BOOK}`,
    `/api/books/${BOOK}/pending`,
    `/api/books/${BOOK}/reviews/1`,
    '/api/books/%2e%2e/reviews',
    '/api/books/%ZZ/reviews',
  ])('lead nowhere at %s', async (path) => {
    expect((await get(path)).status).toBe(404);
  });

  it.each(['reviews', 'posts'])('of the %s of an unknown book say so', async (list) => {
    await refused(await get(`/api/books/nope/${list}`), 404, 'unknown');
  });

  it.each([
    ['PUT', `/api/books/${BOOK}/opinions`, 'POST'],
    ['DELETE', `/api/books/${BOOK}/opinions`, 'POST'],
    ['GET', `/api/books/${BOOK}/opinions`, 'POST'],
    ['OPTIONS', `/api/books/${BOOK}/opinions`, 'POST'],
    ['POST', '/api/ratings', 'GET'],
    ['DELETE', `/api/books/${BOOK}/reviews`, 'GET'],
  ])('refuse %s at %s', async (method, path, allowed) => {
    const response = await get(path, { method });

    expect(response.headers.get('allow')).toBe(allowed);
    await refused(response, 405, 'method');
  });

  it('ask what the books are of the build, once', async () => {
    await reviews();
    await posts();
    await send(post);

    expect(asked).toEqual(['/new-books/index.json']);
  });
});

describe('a book that is not for everyone', () => {
  const decide = (id: string, state: string) =>
    database.sqlite
      .prepare("INSERT OR REPLACE INTO books (id, state, changed_at) VALUES (?, ?, 'x')")
      .run(id, state);
  /** What the routes say of a book, but for its name. */
  const saidOf = async (book: string) =>
    Promise.all(
      [
        get(`/api/books/${book}/reviews`),
        get(`/api/books/${book}/posts`),
        send(post, { book }),
      ].map(async (asked) => {
        const response = await asked;
        return [response.status, [...response.headers], await response.text()];
      }),
    );

  it('is answered for as a book there is not', async () => {
    const unknown = await saidOf('no-such-book');

    expect(unknown.map(([status]) => status)).toEqual([404, 404, 404]);
    expect(await saidOf(WAITING)).toEqual(unknown);
    decide(BOOK, 'waiting');
    expect(await saidOf(BOOK)).toEqual(unknown);
    expect(rows()).toEqual([]);
  });

  it('has its average told to nobody, from the moment it is withdrawn', async () => {
    stored({ stars: 5 });
    stored({ stars: 3, book_id: OTHER });
    stored({ stars: 1, book_id: WAITING });
    expect(Object.keys((await read<Ratings>('/api/ratings')).ratings)).toEqual([BOOK, OTHER]);

    // The averages are kept for a minute: what is shown of them is not.
    decide(BOOK, 'waiting');
    expect(Object.keys((await read<Ratings>('/api/ratings')).ratings)).toEqual([OTHER]);
  });

  it('takes opinions as soon as it is published, and has back those it had', async () => {
    stored({ stars: 5 });
    decide(NEW, 'public');
    expect((await send(post, { book: NEW })).status).toBe(202);

    decide(BOOK, 'waiting');
    decide(BOOK, 'public');
    expect((await reviews()).items).toHaveLength(1);
  });

  it('is not made out from nothing when nobody can have decided: the opinions go on', async () => {
    database.sqlite.exec('DROP TABLE books');

    expect((await get(`/api/books/${BOOK}/reviews`)).status).toBe(200);
    expect((await get(`/api/books/${WAITING}/reviews`)).status).toBe(404);
  });
});

describe('a failure', () => {
  it('says nothing of what failed, and writes nothing of the submission', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    env.DB = {
      prepare: () => {
        throw new Error('D1_ERROR: no such table: opinions');
      },
    };

    await refused(await send({ ...post, text: 'segretissimo' }), 500, 'failed');
    await refused(await get(`/api/books/${BOOK}/reviews`), 500, 'failed');

    expect(JSON.stringify(logged.mock.calls)).not.toContain('segretissimo');
  });
});

describe('the bounds on all together, when many send at once', () => {
  const at = (index: number) => ({ source: `203.0.${Math.floor(index / 200)}.${index % 200}` });

  it('take no more than the hour allows', async () => {
    const answers = await Promise.all(
      Array.from({ length: 150 }, (_, index) => send(post, at(index))),
    );

    expect(answers.filter(({ status }) => status === 202)).toHaveLength(60);
    expect(answers.filter(({ status }) => status === 429)).toHaveLength(90);
    expect(rows()).toHaveLength(60);
  });

  it('take no more than can wait to be read', async () => {
    for (let index = 0; index < 490; index += 1) {
      storedPost({ status: 'pending', created_at: '2026-01-01T00:00:00.000Z' });
    }

    await Promise.all(Array.from({ length: 40 }, (_, index) => send(post, at(index))));

    expect(rows()).toHaveLength(500);
  });
});

describe('submissions paused by the author', () => {
  it.each<[string, Partial<Env>]>([
    ['by the switch', { SUBMISSIONS_PAUSED: 'yes' }],
    ['with no turn for any source', { SUBMISSIONS_PER_SOURCE: '0' }],
  ])('%s are refused and said to be, while reading goes on', async (_case, set) => {
    Object.assign(env, set);
    stored();

    await refused(await send(post), 503, 'paused');

    expect(rows()).toHaveLength(1);
    expect((await reviews()).items).toHaveLength(1);
  });

  // The page asks for the lists before anything is written: it can tell then.
  it.each<[string, Partial<Env>, boolean]>([
    ['the switch is on', { SUBMISSIONS_PAUSED: 'yes' }, true],
    ['no source has a turn', { SUBMISSIONS_PER_SOURCE: '0' }, true],
    ['nothing says so', {}, false],
  ])('is told with both lists when %s', async (_case, set, paused) => {
    Object.assign(env, set);

    for (const list of ['reviews', 'posts']) {
      const response = await get(`/api/books/${BOOK}/${list}`);
      expect(await response.json(), list).toMatchObject({ paused });
    }
  });

  it.each(['', 'no'])('are not paused by "%s"', async (value) => {
    env.SUBMISSIONS_PAUSED = value;

    expect((await send(post)).status).toBe(202);
  });
});

describe('a name that passes for the author', () => {
  it.each(['Mircoso', 'Mirco autore', 'bivio', 'm1rc0so'])('%j is refused', async (name) => {
    await refused(await send({ ...post, name }), 400, 'name');
    expect(rows()).toEqual([]);
  });

  it('can be one more, given by the configuration', async () => {
    env.RESERVED_NAMES = 'redazione, moderatore';

    await refused(await send({ ...post, name: 'La Redazione' }), 400, 'name');
    expect((await send({ ...post, name: 'Ada' })).status).toBe(202);
  });
});

describe('a name in other than Latin letters', () => {
  it.each([
    'M\u200bircoso',
    '\u039cIRCOSO',
    'b\u02c8vio',
    'Ad\u0430',
    '\u0410\u043d\u043d\u0430',
    'Ada 👩',
  ])('%j is refused, and said why', async (name) => {
    await refused(await send({ ...post, name }), 400, 'letters');
    expect(rows()).toEqual([]);
  });

  it('is not asked of the text, which may be written as one likes', async () => {
    const text = 'Прекрасно 👩 (bivio)';

    expect((await send({ ...post, name: 'Nguyễn', text })).status).toBe(202);
    expect(rows()).toMatchObject([{ name: 'Nguyễn', text }]);
  });
});

describe('the averages, kept a little', () => {
  const averages = async () => (await read<Ratings>('/api/ratings')).ratings;

  it('are read again after a minute, and texts are never kept', async () => {
    const first = stored({ stars: 4, text: 'Da togliere' });
    expect((await averages())[BOOK]).toEqual({ average: 4, count: 1 });

    stored({ stars: 2 });
    database.sqlite
      .prepare("UPDATE opinions SET status = 'removed', text = '' WHERE id = ?")
      .run(first);

    expect((await averages())[BOOK]).toEqual({ average: 4, count: 1 });
    // What is taken down is gone at once: only the numbers of all books are a minute old.
    const page = await reviews();
    expect(page.items.map(({ text }) => text)).not.toContain('Da togliere');
    expect(page.rating).toEqual({ average: 2, count: 1 });

    now += 60_001;

    expect((await averages())[BOOK]).toEqual({ average: 2, count: 1 });
  });

  // In the runtime a request cannot wait for what another has asked for: it may never come.
  it('are not shared while they are being read', async () => {
    stored({ stars: 4 });
    const real = env.DB;
    let held = 0;
    let arrived: () => void = () => undefined;
    const reading = new Promise<void>((resolve) => {
      arrived = resolve;
    });
    env.DB = {
      prepare: (sql) => {
        const statement = real.prepare(sql);
        if (held === 0 && sql.includes('GROUP BY book_id')) {
          held += 1;
          const all = () => {
            arrived();
            return new Promise<never>(() => undefined);
          };
          return { ...statement, all };
        }
        return statement;
      },
    };
    void get('/api/ratings');
    // Each request has work of its own to do before it reads: the second could get there first, and
    // be the one that is never answered.
    await reading;

    expect((await averages())[BOOK]).toEqual({ average: 4, count: 1 });
    expect(held).toBe(1);
  });

  it('are not kept where the configuration says so', async () => {
    env.RATINGS_CACHE_SECONDS = '0';
    stored({ stars: 4 });
    await averages();

    stored({ stars: 2 });

    expect((await averages())[BOOK]).toEqual({ average: 3, count: 2 });
  });
});

describe('reading too much', () => {
  const from = (source: string) =>
    get('/api/ratings', { headers: { 'cf-connecting-ip': source } }).then(({ status }) => status);

  it('from one source is refused for ten minutes, and others go on', async () => {
    env.READS_PER_SOURCE = '3';

    const seen = [];
    for (let index = 0; index < 4; index += 1) {
      seen.push(await from('198.51.100.9'));
    }

    expect(seen).toEqual([200, 200, 200, 429]);
    expect(await from('198.51.100.10')).toBe(200);
    // Reading does not use up the turns for writing.
    expect((await send(post, { source: '198.51.100.9' })).status).toBe(202);
    now += 10 * 60 * 1000 + 1;
    expect(await from('198.51.100.9')).toBe(200);
  });

  it('is two hundred in ten minutes unless the configuration says otherwise', async () => {
    for (let index = 0; index < 200; index += 1) {
      await from('198.51.100.9');
    }

    expect(await from('198.51.100.9')).toBe(429);
  });
});

describe('a book for young children', () => {
  it.each(['review', 'post'])('takes no %s from anybody, and keeps nothing', async (kind) => {
    const sent = kind === 'review' ? review : post;

    await refused(await send(sent, { book: SMALL }), 403, 'closed');

    expect(rows()).toEqual([]);
  });

  it('is still read', async () => {
    stored({ book_id: SMALL, text: 'Di un genitore' });

    const response = await get(`/api/books/${SMALL}/reviews`);

    expect(response.status).toBe(200);
    expect(await response.text()).toContain('Di un genitore');
  });
});
