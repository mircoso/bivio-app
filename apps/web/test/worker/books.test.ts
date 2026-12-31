// @vitest-environment node
/** The books that are not the same for everyone: who sees them, and what the others are told. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Awaiting, Differences, ManagedBook } from '../../src/books/shared';
import type { Env } from '../../worker/env';
import { createWorker } from '../../worker/index';
import { openedSession, READING, secretsOf, SESSION_MS, type Secrets } from '../../worker/session';
import { memoryDatabase } from './database';
import { cardOf, draftOf, indexOf } from './index-of';

const HOST = 'https://bivio.test';
const STORY = 'glasshouse-night';
const DRAFT = 'attic-light';
/** A draft that did not pass its checks. */
const ROUGH = 'river-door';
const NOBODY = 'no-such-book';
/** Made up for these tests: they open nothing. */
const SECRETS = {
  MODERATION_KEY: 'a-made-up-key-of-the-tests',
  MODERATION_TOTP: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
};

/** What a build has under the prefix. */
const FILES: Record<string, [type: string, body: string]> = Object.fromEntries(
  [DRAFT, ROUGH].flatMap((id) => [
    [`/new-books/${id}/B00k.json`, ['application/json', `the text of ${id}`]],
    [`/new-books/${id}/img/P1cture.png`, ['image/png', `a picture of ${id}`]],
    [`/new-books/${id}/cover/C0ver.svg`, ['image/svg+xml', `the cover of ${id}`]],
  ]),
);
const PATHS = ['B00k.json', 'img/P1cture.png', 'cover/C0ver.svg'];

let database: ReturnType<typeof memoryDatabase>;
let env: Env;
let worker: ReturnType<typeof createWorker>;
let now: number;
let queries: string[];
/** The files asked of the hosting, the index aside. */
let had: string[];

beforeEach(() => {
  database = memoryDatabase();
  queries = [];
  had = [];
  env = {
    ...SECRETS,
    DB: {
      prepare: (sql) => {
        queries.push(sql);
        return database.DB.prepare(sql);
      },
    },
    ASSETS: {
      fetch: async (request) => {
        const { pathname } = new URL(request.url);
        if (pathname === '/new-books/index.json') {
          return Response.json(indexOf({ [STORY]: true }, draftOf(DRAFT), draftOf(ROUGH, false)));
        }
        had.push(pathname);
        const file = FILES[pathname];
        return file
          ? new Response(file[1], { headers: { 'Content-Type': file[0], ETag: '"a-tag"' } })
          : new Response('<title>404</title>', {
              status: 404,
              headers: { 'Content-Type': 'text/html' },
            });
      },
    },
  };
  now = Date.parse('2026-12-31T10:00:00Z');
  worker = createWorker({ now: () => now });
});

const ask = (path: string, init: RequestInit = {}, host = HOST) =>
  worker.fetch(new Request(`${host}${path}`, init), env);
const cookieOf = async (kind: 'moderating' | 'reading', secrets = SECRETS, time = now) =>
  (
    await openedSession(
      secretsOf({ ...env, ...secrets }) as Secrets,
      time,
      ...(kind === 'reading' ? [READING] : []),
    )
  ).split(';')[0] as string;
const reading = async (path: string) =>
  ask(path, { headers: { cookie: await cookieOf('reading') } });
/** The whole of an answer. */
const whole = async (response: Response) => [
  response.status,
  [...response.headers],
  await response.text(),
];

/** Publishes or withdraws, as the moderation page does. */
async function decide(id: string, action: unknown, cookie?: string) {
  return ask(`/api/moderation/books/${id}`, {
    method: 'POST',
    headers: {
      cookie: cookie ?? (await cookieOf('moderating')),
      origin: HOST,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ action }),
  });
}
const differences = async () => (await (await ask('/new-books/shelf.json')).json()) as Differences;
const listed = async () =>
  (
    (await (
      await ask('/api/moderation/books', { headers: { cookie: await cookieOf('moderating') } })
    ).json()) as { items: ManagedBook[] }
  ).items;

describe('a draft, for who is not its administrator', () => {
  it.each(PATHS)('is answered as what is not there, to the last header: %s', async (path) => {
    const unknown = await whole(await ask(`/new-books/${NOBODY}/${path}`));
    expect(unknown[0]).toBe(404);

    for (const book of [DRAFT, ROUGH]) {
      expect(await whole(await ask(`/new-books/${book}/${path}`))).toEqual(unknown);
    }
  });

  it('has the same asked of the database and of the hosting as what is not there', async () => {
    await ask(`/new-books/${NOBODY}/B00k.json`);
    const [asked, files] = [queries, had];
    [queries, had] = [[], []];

    await ask(`/new-books/${DRAFT}/B00k.json`);

    expect(queries).toEqual(asked);
    expect(had).toEqual(files);
  });

  it.each([
    ['the session of the moderation', async () => cookieOf('moderating')],
    [
      'that session under the name of the other',
      async () => (await cookieOf('moderating')).replace('moderation', 'reading'),
    ],
    [
      'a session of another key',
      async () => cookieOf('reading', { ...SECRETS, MODERATION_KEY: 'some-other-key-of-tests' }),
    ],
    ['a session that has ended', async () => cookieOf('reading', SECRETS, now - SESSION_MS)],
    ['a made-up one', async () => `bivio_reading=${now + 1000}.${'0'.repeat(64)}`],
  ])('is not there with %s', async (_case, cookie) => {
    const headers = { cookie: await cookie() };

    for (const path of [`${DRAFT}/B00k.json`, 'awaiting.json']) {
      expect((await ask(`/new-books/${path}`, { headers })).status, path).toBe(404);
    }
  });

  it('is not there over a connection that is not encrypted, whoever asks', async () => {
    const headers = { cookie: await cookieOf('reading') };

    const response = await ask(
      `/new-books/${DRAFT}/B00k.json`,
      { headers },
      'http://bivio.mircoso.com',
    );
    expect(response.status).toBe(404);
  });

  it('is not there when the moderation is not set up', async () => {
    const headers = { cookie: await cookieOf('reading') };
    delete env.MODERATION_TOTP;

    expect((await ask(`/new-books/${DRAFT}/B00k.json`, { headers })).status).toBe(404);
  });

  it('is named nowhere', async () => {
    expect(await differences()).toEqual({ format: 1, add: [], hide: [] });
    for (const path of ['index.json', 'awaiting.json', '', `${DRAFT}`, `${DRAFT}/`]) {
      const response = await ask(`/new-books/${path}`);
      expect(response.status, path).toBe(404);
      expect(await response.text()).not.toContain(DRAFT);
    }
  });
});

describe('the list the build writes for the server', () => {
  it('is given to nobody, not even to the administrator', async () => {
    expect((await reading('/new-books/index.json')).status).toBe(404);
  });
});

describe('a draft, for its administrator', () => {
  it.each(PATHS)('is read, and kept by nobody on the way: %s', async (path) => {
    const response = await reading(`/new-books/${DRAFT}/${path}`);

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('etag')).toBeNull();
    expect(await response.text()).toContain(DRAFT);
  });

  it('is listed with the others, one that did not pass its checks too', async () => {
    const response = await reading('/new-books/awaiting.json');

    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({
      format: 1,
      books: [cardOf(DRAFT), cardOf(ROUGH)],
      held: [],
      until: now + SESSION_MS,
    } satisfies Awaiting);
  });

  it('is only read: nothing but a reading is taken', async () => {
    const headers = { cookie: await cookieOf('reading'), origin: HOST };
    const unknown = await whole(
      await ask(`/new-books/${NOBODY}/B00k.json`, { method: 'POST', headers }),
    );

    expect(
      await whole(await ask(`/new-books/${DRAFT}/B00k.json`, { method: 'POST', headers })),
    ).toEqual(unknown);
  });

  it('says of a file it has not got what is said of any', async () => {
    expect(await whole(await reading(`/new-books/${DRAFT}/0ther.json`))).toEqual(
      await whole(await ask(`/new-books/${NOBODY}/0ther.json`)),
    );
  });
});

describe('publishing a draft', () => {
  it('gives it to everyone at once, and takes it back at once', async () => {
    expect(await (await decide(DRAFT, 'publish')).json()).toEqual({ changed: [DRAFT] });

    const response = await ask(`/new-books/${DRAFT}/B00k.json`);
    expect(response.status).toBe(200);
    // Asked about at each use: one withdrawn is not shown by who had it.
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    expect(response.headers.get('etag')).toBe('"a-tag"');
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
    expect(await differences()).toEqual({ format: 1, add: [cardOf(DRAFT)], hide: [] });
    expect(await (await reading('/new-books/awaiting.json')).json()).toMatchObject({
      books: [{ id: ROUGH }],
    });

    expect((await decide(DRAFT, 'withdraw')).status).toBe(200);
    // It is told that nothing was left to do.
    expect((await decide(DRAFT, 'withdraw')).status).toBe(409);
    expect(await whole(await ask(`/new-books/${DRAFT}/B00k.json`))).toEqual(
      await whole(await ask(`/new-books/${NOBODY}/B00k.json`)),
    );
    // It was never part of the app: nobody is told to leave it out.
    expect(await differences()).toEqual({ format: 1, add: [], hide: [] });
  });

  it('is refused when it did not pass its checks, and changes nothing', async () => {
    const response = await decide(ROUGH, 'publish');

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: 'unready' });
    expect(database.sqlite.prepare('SELECT * FROM books').all()).toEqual([]);
  });

  it('does not last for a version that no longer passes them', async () => {
    database.sqlite.exec(
      `INSERT INTO books (id, state, changed_at) VALUES ('${ROUGH}', 'public', 'x')`,
    );

    expect((await ask(`/new-books/${ROUGH}/B00k.json`)).status).toBe(404);
    expect((await differences()).add).toEqual([]);
    expect(await listed()).toContainEqual(expect.objectContaining({ id: ROUGH, state: 'waiting' }));
  });

  it('is done once, however many ask at once', async () => {
    const cookie = await cookieOf('moderating');
    const answers = await Promise.all(
      Array.from({ length: 6 }, () => decide(DRAFT, 'publish', cookie)),
    );

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409, 409, 409, 409, 409]);
  });
});

describe('withdrawing a book of the app', () => {
  it('has everyone told to leave it out, and its administrator told that it waits', async () => {
    expect((await decide(STORY, 'publish')).status).toBe(409);
    expect((await decide(STORY, 'withdraw')).status).toBe(200);
    expect((await decide(STORY, 'withdraw')).status).toBe(409);

    expect(await differences()).toEqual({ format: 1, add: [], hide: [STORY] });
    expect(await (await reading('/new-books/awaiting.json')).json()).toMatchObject({
      held: [STORY],
    });

    expect((await decide(STORY, 'publish')).status).toBe(200);
    expect((await differences()).hide).toEqual([]);
  });

  it('goes on being told once its folder is among the drafts, until it is published again', async () => {
    await decide(STORY, 'withdraw');
    const { fetch } = env.ASSETS;
    env.ASSETS.fetch = async (request) =>
      new URL(request.url).pathname === '/new-books/index.json'
        ? Response.json(indexOf({}, draftOf(STORY)))
        : fetch(request);
    // Another version of the app, with a server of its own.
    worker = createWorker({ now: () => now });

    expect(await differences()).toEqual({ format: 1, add: [], hide: [STORY] });
    await decide(STORY, 'publish');
    expect(await differences()).toEqual({ format: 1, add: [cardOf(STORY)], hide: [] });
    await decide(STORY, 'withdraw');
    expect(await differences()).toEqual({ format: 1, add: [], hide: [STORY] });
  });
});

describe('a draft withdrawn whose folder is then put among the stories', () => {
  it('is part of the app and still waits: everyone is told to leave it out', async () => {
    await decide(DRAFT, 'publish');
    await decide(DRAFT, 'withdraw');
    env.ASSETS.fetch = async () => Response.json(indexOf({ [DRAFT]: true }));
    worker = createWorker({ now: () => now });

    expect(await differences()).toEqual({ format: 1, add: [], hide: [DRAFT] });
  });
});

describe('a book published from here whose folder is then among the stories', () => {
  it('goes on being told of: the apps of before that have not got it', async () => {
    await decide(DRAFT, 'publish');
    env.ASSETS.fetch = async () => Response.json(indexOf({ [STORY]: true, [DRAFT]: true }));
    worker = createWorker({ now: () => now });

    expect(await differences()).toEqual({ format: 1, add: [cardOf(DRAFT, false)], hide: [] });
  });
});

describe('the routes of the moderation page', () => {
  it('list every book, with what can be done of it', async () => {
    await decide(DRAFT, 'publish');

    expect(await listed()).toEqual([
      { id: STORY, state: 'public', card: cardOf(STORY, false) },
      {
        id: DRAFT,
        state: 'public',
        card: cardOf(DRAFT),
        draft: { ready: true },
        changed: '2026-12-31T10:00:00.000Z',
      },
      { id: ROUGH, state: 'waiting', card: cardOf(ROUGH), draft: { ready: false } },
    ]);
  });

  it.each([
    ['nothing', async () => ''],
    ['the session that only reads', async () => cookieOf('reading')],
    [
      'that session under the name of the other',
      async () => (await cookieOf('reading')).replace('reading', 'moderation'),
    ],
  ])('are not there with %s', async (_case, cookie) => {
    const sent = await cookie();

    expect((await ask('/api/moderation/books', { headers: { cookie: sent } })).status).toBe(404);
    expect((await decide(DRAFT, 'publish', sent)).status).toBe(404);
    expect(await differences()).toEqual({ format: 1, add: [], hide: [] });
  });

  it.each<[string, Record<string, string>, unknown, number]>([
    ['from another site', { origin: 'https://example.org' }, { action: 'publish' }, 403],
    ['of another type', { 'content-type': 'text/plain' }, { action: 'publish' }, 415],
    ['that is not one', {}, { action: 'approve' }, 400],
    ['with something else', {}, { action: 'publish', state: 'public' }, 400],
  ])('refuse what comes %s', async (_case, headers, body, status) => {
    const response = await ask(`/api/moderation/books/${DRAFT}`, {
      method: 'POST',
      headers: {
        cookie: await cookieOf('moderating'),
        origin: HOST,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
    });

    expect(response.status).toBe(status);
    expect(await differences()).toEqual({ format: 1, add: [], hide: [] });
  });

  it('refuse one that does not say where it comes from', async () => {
    const response = await ask(`/api/moderation/books/${DRAFT}`, {
      method: 'POST',
      headers: { cookie: await cookieOf('moderating'), 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'publish' }),
    });

    expect(response.status).toBe(403);
  });

  it('know no other book', async () => {
    expect((await decide(NOBODY, 'withdraw')).status).toBe(404);
    expect((await decide("x'; DROP TABLE books", 'withdraw')).status).toBe(404);
    expect(database.sqlite.prepare('SELECT * FROM books').all()).toEqual([]);
  });
});

describe('without the database', () => {
  it('and only the table missing, every book is as its folder says', async () => {
    database.sqlite.exec('DROP TABLE books');

    expect(await differences()).toEqual({ format: 1, add: [], hide: [] });
    expect((await ask(`/new-books/${DRAFT}/B00k.json`)).status).toBe(404);
    expect((await reading(`/new-books/${DRAFT}/B00k.json`)).status).toBe(200);
  });

  it('nothing is made up, and no book is told from another', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    env.DB = {
      prepare: () => {
        throw new Error('D1_ERROR: the database is away');
      },
    };

    const answers = await Promise.all(
      ['shelf.json', `${DRAFT}/B00k.json`, `${NOBODY}/B00k.json`].map(async (path) =>
        whole(await ask(`/new-books/${path}`)),
      ),
    );
    expect(answers[0]?.[0]).toBe(503);
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
    logged.mockRestore();
  });
});
