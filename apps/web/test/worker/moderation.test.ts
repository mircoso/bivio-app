// @vitest-environment node
/** The routes of the moderation page, on a real database made by the migrations. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModerationList } from '../../src/opinions/moderation';
import type { Env } from '../../worker/env';
import { createWorker } from '../../worker/index';
import { equalBytes } from '../../worker/bytes';
import { codeAt, seedOf, STEP_MS } from '../../worker/totp';
import { memoryDatabase } from './database';
import { indexOf } from './index-of';

const HOST = 'https://bivio.test';
const BOOK = 'glasshouse-night';
/** Made up for these tests: it opens nothing. */
const KEY = 'a-made-up-key-of-the-tests';
const OTHER_KEY = 'another-made-up-key-of-the-tests';
/** The secrets of the codes are as made up as the keys. */
const TOTP = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const OTHER_TOTP = 'MZXW6YTBOJTG633CMFZGM33PMJQXE3LN';
const SOURCE = '203.0.113.7';
const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

let database: ReturnType<typeof memoryDatabase>;
let env: Env;
let worker: ReturnType<typeof createWorker>;
let now: number;
let queries: number;

beforeEach(() => {
  database = memoryDatabase();
  queries = 0;
  env = {
    DB: {
      prepare: (sql) => {
        queries += 1;
        return database.DB.prepare(sql);
      },
    },
    ASSETS: {
      fetch: async (request) => {
        const { pathname } = new URL(request.url);
        if (pathname === '/new-books/index.json') {
          return Response.json(indexOf({ [BOOK]: true }));
        }
        return pathname === '/moderation'
          ? new Response('<title>the page</title>', { headers: { 'content-type': 'text/html' } })
          : new Response('<title>404</title>', { status: 404 });
      },
    },
    MODERATION_KEY: KEY,
    MODERATION_TOTP: TOTP,
  };
  now = Date.parse('2026-12-31T10:00:00Z');
  worker = createWorker({ now: () => now });
});

interface Asked {
  method?: string;
  body?: unknown;
  cookie?: string | undefined;
  source?: string;
  headers?: Record<string, string | null>;
  /** The address asked, when not the usual one. */
  host?: string;
}

function ask(
  path: string,
  { method = 'GET', body, cookie, source = SOURCE, headers, host = HOST }: Asked = {},
) {
  const sent = new Headers({ 'cf-connecting-ip': source });
  if (method !== 'GET') {
    sent.set('origin', host);
  }
  if (body !== undefined) {
    sent.set('content-type', 'application/json');
  }
  if (cookie !== undefined) {
    sent.set('cookie', cookie);
  }
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (value === null) {
      sent.delete(name);
    } else {
      sent.set(name, value);
    }
  }
  return worker.fetch(
    new Request(`${host}${path}`, {
      method,
      headers: sent,
      ...(body !== undefined && {
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    }),
    env,
  );
}

/** The code the app shows, now or so many steps away. */
const codeOf = (away = 0, secret = TOTP) =>
  codeAt(seedOf(secret) as Uint8Array<ArrayBuffer>, Math.floor(now / STEP_MS) + away);

/** Sends the two as the page does. */
const send = (key: unknown, code: unknown, how: Asked = {}) =>
  ask('/api/moderation/session', { method: 'POST', body: { key, code }, ...how });

/** Signs in with a right code, which counts as not used yet: that it is good once is tried apart. */
async function signIn(key: unknown = KEY, how: Asked = {}) {
  database.sqlite.exec('DELETE FROM moderation_codes');
  return send(key, await codeOf(0, env.MODERATION_TOTP), how);
}

const cookieOf = (response: Response) =>
  (response.headers.get('set-cookie') ?? '').split(';')[0] as string;

/** The cookie of a session just opened. */
async function session(): Promise<string> {
  const response = await signIn();
  expect(response.status).toBe(200);
  return cookieOf(response);
}

const act = (id: number | string, body: unknown, how: Asked = {}) =>
  ask(`/api/moderation/items/${id}`, { method: 'POST', body, ...how });

const list = async (of: 'pending' | 'published', cookie: string) =>
  (await (await ask(`/api/moderation/${of}`, { cookie })).json()) as ModerationList;

type Column = string | number | null;

/** Puts a contribution straight into the database, waiting unless said otherwise. */
function stored(over: Record<string, Column> = {}): number {
  const row = {
    book_id: BOOK,
    kind: 'review',
    parent_id: null,
    stars: 4,
    text: 'Bello.',
    name: 'Ada',
    language: 'it',
    spoiler: 0,
    status: 'pending',
    created_at: '2026-12-30T08:15:00.000Z',
    ...over,
  };
  const columns = Object.keys(row);
  const added = database.sqlite
    .prepare(`INSERT INTO opinions (${columns.join()}) VALUES (${columns.map(() => '?').join()})`)
    .run(...Object.values(row));
  return Number(added.lastInsertRowid);
}
const post = (over: Record<string, Column> = {}) => stored({ kind: 'post', stars: null, ...over });
const reply = (parent: number, over: Record<string, Column> = {}) =>
  stored({ kind: 'reply', stars: null, parent_id: parent, ...over });

const row = (id: number) =>
  database.sqlite
    .prepare('SELECT status, text, name, spoiler FROM opinions WHERE id = ?')
    .get(id) as { status: string; text: string; name: string; spoiler: number };
const attempts = () =>
  database.sqlite.prepare('SELECT * FROM moderation_attempts').all() as Record<string, unknown>[];

/** All there is to tell of an answer. */
const whole = async (response: Response) => ({
  status: response.status,
  headers: Object.fromEntries(response.headers),
  body: await response.text(),
});

/** Every address of the moderation, asked in the way that would work. */
const ROUTES: [string, string, unknown?][] = [
  ['POST', '/api/moderation/session', { key: KEY, code: '123456' }],
  ['DELETE', '/api/moderation/session'],
  ['GET', '/api/moderation/pending'],
  ['GET', '/api/moderation/published'],
  ['POST', '/api/moderation/items/1', { action: 'approve' }],
];

describe('without the secret', () => {
  it.each([
    ['absent', undefined],
    ['empty', ''],
    ['of spaces', ' '.repeat(40)],
    ['too short', 'fifteen-letters'],
    ['too short but for its spaces', '  fifteen-letters  '],
  ])('nothing of the moderation is there: %s', async (_case, secret) => {
    const id = stored();
    // A session opened while the secret was there opens nothing once it is not.
    const cookie = await session();
    if (secret === undefined) {
      delete env.MODERATION_KEY;
    } else {
      env.MODERATION_KEY = secret;
    }
    const unknown = {
      GET: await whole(await ask('/api/nothing')),
      POST: await whole(await ask('/api/nothing', { method: 'POST', body: {} })),
      DELETE: await whole(await ask('/api/nothing', { method: 'DELETE' })),
    } as Record<string, unknown>;

    for (const [method, path, body] of ROUTES) {
      const answered = await whole(await ask(path, { method, body, cookie }));
      expect(answered, `${method} ${path}`).toEqual(unknown[method]);
      expect(answered.status).toBe(404);
    }
    // The short key itself does not open anything either.
    expect((await signIn(secret ?? '')).status).toBe(404);
    for (const path of ['/moderazione', '/moderation', '/moderation.html', '/moderation/']) {
      expect(await whole(await ask(path)), path).toEqual(await whole(await ask('/nothing')));
    }
    expect(row(id).status).toBe('pending');
  });

  it.each([
    ['absent', undefined],
    ['empty', ''],
    ['not in base32', 'this-is-not-base32-at-all-18'],
    ['too short', TOTP.slice(0, 24)],
  ])('nor is it without that of the codes, with the key set: %s', async (_case, secret) => {
    const id = stored();
    const cookie = await session();
    const code = await codeOf();
    if (secret === undefined) {
      delete env.MODERATION_TOTP;
    } else {
      env.MODERATION_TOTP = secret;
    }

    // The key alone, or with anything, does not open: there is no way back to it.
    for (const body of [{ key: KEY, code }, { key: KEY, code: '' }, { key: KEY }]) {
      expect((await ask('/api/moderation/session', { method: 'POST', body })).status).toBe(404);
    }
    for (const [method, path, body] of ROUTES) {
      const unknown = await whole(await ask('/api/nothing', { method, body }));
      expect(await whole(await ask(path, { method, body, cookie })), path).toEqual(unknown);
    }
    for (const path of ['/moderazione', '/moderation']) {
      expect(await whole(await ask(path)), path).toEqual(await whole(await ask('/nothing')));
    }
    expect(row(id).status).toBe('pending');
    expect(attempts()).toEqual([]);
  });

  it('the opinions work as with it', async () => {
    delete env.MODERATION_KEY;

    expect((await ask('/api/ratings')).status).toBe(200);
  });
});

describe('the page', () => {
  it.each(['/moderazione', '/moderation'])('is at %s, for nobody else to keep', async (path) => {
    const response = await ask(path);

    expect(response.status).toBe(200);
    expect(await response.text()).toContain('the page');
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    const policy = response.headers.get('content-security-policy') ?? '';
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'self'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).not.toContain('unsafe');
  });

  it('is at no other address', async () => {
    for (const path of ['/moderation.html', '/moderation/', '/moderazione/x', '/moderations']) {
      expect((await ask(path)).status, path).toBe(404);
    }
  });
});

describe('at the address of the hosting', () => {
  const host = 'https://bivio.somebody.workers.dev';
  beforeEach(() => {
    env.OFFICIAL_HOST = 'bivio.test';
  });

  it('the page sends to the official one', async () => {
    const response = await ask('/moderazione?a=1', { host });

    expect(response.status).toBe(301);
    expect(response.headers.get('location')).toBe(`${HOST}/moderazione?a=1`);
    // Also from the address that is not encrypted, in one step.
    const clear = await ask('/moderazione', { host: 'http://bivio.somebody.workers.dev' });
    expect(clear.headers.get('location')).toBe(`${HOST}/moderazione`);
  });

  it('it says nothing of itself when it is not set up', async () => {
    delete env.MODERATION_KEY;

    expect((await ask('/moderazione', { host })).status).toBe(404);
  });

  it('the rest of the app is where it was, for who has games there', async () => {
    expect((await ask('/api/ratings', { host })).status).toBe(200);
    expect((await ask('/', { host })).status).not.toBe(301);
  });

  it('a copy that names no official one keeps its own page', async () => {
    delete env.OFFICIAL_HOST;

    expect((await ask('/moderazione', { host })).status).toBe(200);
  });

  it('no other name is taken for it', async () => {
    for (const other of ['https://bivio.test', 'https://workers.dev.evil.example']) {
      expect((await ask('/moderazione', { host: other })).status, other).toBe(200);
    }
  });
});

describe('over a connection that is not encrypted', () => {
  const host = 'http://bivio.test';

  it.each(['/moderazione', '/moderation'])(
    'the page at %s sends to the encrypted one, before any key is typed',
    async (path) => {
      const response = await ask(`${path}?a=1`, { host });

      expect(response.status).toBe(301);
      expect(response.headers.get('location')).toBe(`${HOST}${path}?a=1`);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.text()).toBe('');
    },
  );

  it('the page tells the browser never to come that way again', async () => {
    const response = await ask('/moderazione');

    expect(response.headers.get('strict-transport-security')).toBe('max-age=31536000');
  });

  it('the page is not there without the key, as any address', async () => {
    delete env.MODERATION_KEY;

    expect((await ask('/moderazione', { host })).status).toBe(404);
  });

  it('no route takes anything, neither the right key nor a session that holds', async () => {
    const id = stored();
    const cookie = await session();
    for (const [method, path, body] of ROUTES) {
      const unknown = await whole(await ask('/api/nothing', { method, body, host }));
      expect(await whole(await ask(path, { method, body, cookie, host })), path).toEqual(unknown);
    }
    expect(row(id).status).toBe('pending');
    expect(attempts()).toEqual([]);
  });

  it.each([
    ['X-Forwarded-Proto', { 'x-forwarded-proto': 'https' }],
    ['X-Forwarded-Protocol', { 'x-forwarded-protocol': 'https' }],
    ['X-Forwarded-Ssl', { 'x-forwarded-ssl': 'on' }],
    ['X-Url-Scheme', { 'x-url-scheme': 'https' }],
    ['X-Forwarded-Host', { 'x-forwarded-host': 'localhost' }],
    ['Host', { host: 'localhost' }],
    ['CF-Visitor', { 'cf-visitor': '{"scheme":"https"}' }],
    ['Forwarded', { forwarded: 'proto=https;host=localhost' }],
  ])('what the sender says of the connection is not believed: %s', async (_name, headers) => {
    const cookie = await session();

    expect((await signIn(KEY, { host, headers })).status).toBe(404);
    expect((await ask('/api/moderation/pending', { host, cookie, headers })).status).toBe(404);
    expect((await ask('/moderazione', { host, headers })).status).toBe(301);
  });

  it.each([
    'http://bivio.localhost.test',
    'http://localhost.evil.example',
    'http://127.0.0.1.nip.io',
  ])('a name that only looks like this machine is not it: %s', async (other) => {
    expect((await signIn(KEY, { host: other })).status).toBe(404);
    expect((await ask('/moderazione', { host: other })).status).toBe(301);
  });

  it.each(['http://localhost:8787', 'http://127.0.0.1:8787', 'http://[::1]:8787'])(
    'it works all the same on this machine, where it is tried: %s',
    async (local) => {
      expect((await ask('/moderazione', { host: local })).status).toBe(200);
      expect((await signIn(KEY, { host: local })).status).toBe(200);
    },
  );
});

describe('the comparison all rests on', () => {
  const digest = () => Uint8Array.from({ length: 32 }, (_, at) => at * 7);

  it('notices a difference of one bit, wherever it is', () => {
    expect(equalBytes(digest(), digest())).toBe(true);
    for (let at = 0; at < 32; at += 1) {
      for (let bit = 0; bit < 8; bit += 1) {
        const other = digest();
        other[at] = (other[at] as number) ^ (1 << bit);
        expect(equalBytes(digest(), other), `byte ${at}, bit ${bit}`).toBe(false);
        expect(equalBytes(other, digest()), `byte ${at}, bit ${bit}`).toBe(false);
      }
    }
  });

  it('takes nothing shorter or longer for the same', () => {
    expect(equalBytes(digest(), digest().slice(0, 31))).toBe(false);
    expect(equalBytes(digest().slice(0, 31), digest())).toBe(false);
    expect(equalBytes(new Uint8Array(), digest())).toBe(false);
  });

  it('lets no altered signature through, whichever sign of it is changed', async () => {
    const cookie = await session();
    const [head, signature] = cookie.split('.') as [string, string];
    const altered = Array.from(signature).flatMap((sign, at) =>
      Array.from('0123456789abcdef')
        .filter((other) => other !== sign)
        .map((other) => `${head}.${signature.slice(0, at)}${other}${signature.slice(at + 1)}`),
    );
    expect(altered).toHaveLength(64 * 15);

    const statuses = await Promise.all(
      altered.map(async (one) => (await ask('/api/moderation/pending', { cookie: one })).status),
    );

    expect(statuses.filter((status) => status !== 404)).toEqual([]);
    expect((await ask('/api/moderation/pending', { cookie })).status).toBe(200);
  });
});

describe('signing in', () => {
  it('opens a session of twelve hours, in a cookie no script can read', async () => {
    const response = await signIn();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const [moderating = '', reading = ''] = response.headers.getSetCookie();
    const [value, ...attributes] = moderating.split('; ');
    expect(value).toMatch(/^bivio_moderation=[\w.-]+$/);
    expect(attributes.sort()).toEqual([
      'HttpOnly',
      'Max-Age=43200',
      'Path=/api/moderation',
      'SameSite=Strict',
      'Secure',
    ]);
    expect((await ask('/api/moderation/pending', { cookie: value })).status).toBe(200);
    // Beside it, one that only reads the books that wait, and goes nowhere else.
    const [read, ...others] = reading.split('; ');
    expect(read).toMatch(/^bivio_reading=[\w.-]+$/);
    expect(others.sort()).toEqual([
      'HttpOnly',
      'Max-Age=43200',
      'Path=/new-books',
      'SameSite=Strict',
      'Secure',
    ]);
    expect((await ask('/new-books/awaiting.json', { cookie: read })).status).toBe(200);
  });

  it('says nothing of the key in the cookie, the answer or the database', async () => {
    const response = await signIn();
    const said = JSON.stringify(await whole(response));
    await signIn('a-wrong-key-of-the-tests');

    expect(said).not.toContain(KEY);
    expect(said).not.toContain(TOTP);
    expect(JSON.stringify(attempts())).not.toMatch(/key-of-the-tests/);
  });

  it('takes no notice of spaces around the key', async () => {
    env.MODERATION_KEY = `${KEY}\n`;

    expect((await signIn(` ${KEY} `)).status).toBe(200);
  });

  it.each([
    ['another', OTHER_KEY],
    ['the beginning of it', KEY.slice(0, -1)],
    ['it and more', `${KEY}x`],
    ['it in capitals', KEY.toUpperCase()],
    ['nothing', ''],
  ])('refuses a key that is not the one: %s', async (_case, key) => {
    const response = await signIn(key);

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: 'credentials' });
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it.each<[string, Asked, number, string]>([
    ['a key that is not a text', { body: { key: 5, code: '123456' } }, 400, 'invalid'],
    ['a code that is not a text', { body: { key: KEY, code: 123456 } }, 400, 'invalid'],
    ['the key alone', { body: { key: KEY } }, 400, 'invalid'],
    ['a code alone', { body: { code: '123456' } }, 400, 'invalid'],
    ['a field more', { body: { key: KEY, code: '123456', more: 1 } }, 400, 'invalid'],
    ['broken JSON', { body: '{' }, 400, 'invalid'],
    ['a list', { body: [KEY] }, 400, 'invalid'],
    ['a huge body', { body: { key: 'a'.repeat(20_000), code: '' } }, 413, 'large'],
    ['a form', { headers: { 'content-type': 'application/x-www-form-urlencoded' } }, 415, 'type'],
  ])('refuses %s', async (_case, how, status, error) => {
    const response = await signIn(KEY, how);

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error });
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('writes nothing of what was sent to a log when it fails', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    database.sqlite.exec('DROP TABLE moderation_attempts');

    // As before the migration has been applied: closed, never open.
    const response = await signIn();

    expect(response.status).toBe(500);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errors).toHaveBeenCalled();
    expect(JSON.stringify(errors.mock.calls)).not.toContain(KEY);
  });
});

describe('the code', () => {
  const used = () =>
    database.sqlite.prepare('SELECT * FROM moderation_codes').all() as { step: number }[];

  it.each([-1, 0, 1])('of the app opens a session, %s steps away', async (away) => {
    expect((await send(KEY, await codeOf(away))).status).toBe(200);
  });

  it('is told apart from no other refusal: a wrong key, a wrong code, both, one used', async () => {
    const good = await codeOf();
    const wrongCode = good === '000000' ? '000001' : '000000';
    const refusals = [
      await send(OTHER_KEY, good, { source: '192.0.2.1' }),
      await send(KEY, wrongCode, { source: '192.0.2.2' }),
      await send(OTHER_KEY, wrongCode, { source: '192.0.2.3' }),
      await send(KEY, '', { source: '192.0.2.4' }),
      await send(KEY, await codeOf(-2), { source: '192.0.2.5' }),
      await send(KEY, await codeOf(2), { source: '192.0.2.6' }),
      await send(KEY, await codeOf(0, OTHER_TOTP), { source: '192.0.2.7' }),
    ];
    // None of them has used the code up.
    expect((await send(KEY, good)).status).toBe(200);
    refusals.push(await send(KEY, good, { source: '192.0.2.8' }));

    const told = await Promise.all(refusals.map(whole));
    expect(told[0]).toMatchObject({ status: 401, body: '{"error":"credentials"}' });
    for (const one of told) {
      expect(one).toEqual(told[0]);
    }
    // Each has been counted, and what signed in has not.
    expect(attempts()).toHaveLength(refusals.length);
  });

  it('takes the same work to refuse, whichever is wrong', async () => {
    const good = await codeOf();
    const signing = vi.spyOn(crypto.subtle, 'sign');
    const work = [];
    for (const [key, code] of [
      [OTHER_KEY, good],
      [KEY, '000000'],
      [OTHER_KEY, 'x'],
      ['', ''],
    ]) {
      signing.mockClear();
      queries = 0;
      await send(key, code);
      work.push([signing.mock.calls.length, queries]);
    }
    signing.mockRestore();

    expect(new Set(work.map((one) => one.join())).size, JSON.stringify(work)).toBe(1);
  });

  it('that is wrong counts with the wrong keys, and stops the right ones after five', async () => {
    for (let turn = 0; turn < 5; turn += 1) {
      const key = turn % 2 === 0 ? KEY : OTHER_KEY;
      expect((await send(key, 'wrong!')).status).toBe(401);
    }

    expect((await send(KEY, await codeOf())).status).toBe(429);
  });

  it('is good once', async () => {
    const code = await codeOf();

    expect((await send(KEY, code)).status).toBe(200);
    expect((await send(KEY, code)).status).toBe(401);
    now += STEP_MS;
    expect((await send(KEY, code)).status).toBe(401);
    expect((await send(KEY, await codeOf())).status).toBe(200);
  });

  it('is not good once a later one has been used', async () => {
    const [before, current, next] = [await codeOf(-1), await codeOf(), await codeOf(1)];

    expect((await send(KEY, next)).status).toBe(200);
    expect((await send(KEY, current)).status).toBe(401);
    expect((await send(KEY, before)).status).toBe(401);
    expect(used()).toHaveLength(1);
  });

  it('opens one session alone when it is sent many times at once', async () => {
    const code = await codeOf();
    const answers = await Promise.all(
      Array.from({ length: 30 }, (_, turn) => {
        worker = createWorker({ now: () => now });
        return send(KEY, code, { source: `192.0.2.${turn}` });
      }),
    );

    expect(answers.filter(({ status }) => status === 200)).toHaveLength(1);
    expect(answers.filter(({ status }) => status === 401)).toHaveLength(29);
    expect(answers.filter(({ headers }) => headers.has('set-cookie'))).toHaveLength(1);
  });

  it('opens nothing before the migration that remembers those used', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    database.sqlite.exec('DROP TABLE moderation_codes');
    const code = await codeOf();

    // Whatever is sent: it does not tell that the key and the code were right.
    for (const [key, sent] of [
      [KEY, code],
      [OTHER_KEY, code],
      [KEY, '000000'],
    ]) {
      const response = await send(key, sent);
      expect(response.status).toBe(500);
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(await response.json()).toEqual({ error: 'failed' });
    }
    const said = JSON.stringify(errors.mock.calls);
    for (const secret of [KEY, TOTP, code]) {
      expect(said).not.toContain(secret);
    }
  });

  it('is of the new secret alone once it has been set again, and open sessions end', async () => {
    const cookie = await session();
    now += STEP_MS;
    const old = await codeOf();

    env.MODERATION_TOTP = OTHER_TOTP;

    expect((await ask('/api/moderation/pending', { cookie })).status).toBe(404);
    expect((await send(KEY, old)).status).toBe(401);
    expect((await send(KEY, await codeOf(0, OTHER_TOTP))).status).toBe(200);
  });
});

describe('a request from another site', () => {
  const elsewhere: [string, Record<string, string | null>][] = [
    ['of another site', { origin: 'https://evil.example' }],
    ['of a site under the same domain', { origin: 'https://evil.bivio.test' }],
    ['of no site that can be named', { origin: 'null' }],
    ['that names none', { origin: null }],
    ['that the browser says is from elsewhere', { 'sec-fetch-site': 'cross-site' }],
    ['that the browser says is from a sibling', { 'sec-fetch-site': 'same-site' }],
  ];

  it.each(elsewhere)('%s does not sign in, nor use up the attempts', async (_case, headers) => {
    for (let turn = 0; turn < 30; turn += 1) {
      expect((await signIn(KEY, { headers })).status).toBe(403);
    }

    expect(attempts()).toEqual([]);
    expect((await signIn()).status).toBe(200);
  });

  it.each(elsewhere)('%s changes nothing', async (_case, headers) => {
    const id = stored();
    const cookie = await session();

    const response = await act(id, { action: 'approve' }, { cookie, headers });

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: 'origin' });
    expect(row(id).status).toBe('pending');
    const leaving = await ask('/api/moderation/session', { method: 'DELETE', cookie, headers });
    expect(leaving.status).toBe(403);
    expect(leaving.headers.get('set-cookie')).toBeNull();
  });
});

describe('the limit of the attempts', () => {
  const wrong = (source = SOURCE) => signIn('not-the-key-of-the-tests', { source });

  it('stops a source after five wrong keys, the right one included, for ten minutes', async () => {
    for (let turn = 0; turn < 5; turn += 1) {
      expect((await wrong()).status).toBe(401);
      now += MINUTE;
    }

    const refused = await signIn();
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: 'limited' });
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    // Another source is not stopped by it.
    expect((await signIn(KEY, { source: '198.51.100.9' })).status).toBe(200);

    now += 10 * MINUTE;
    expect((await signIn()).status).toBe(200);
  });

  /** What anyone can write in a request: only Cloudflare writes `CF-Connecting-IP`. */
  const forged = (turn: number) => ({
    'x-forwarded-for': `192.0.2.${turn}`,
    'x-real-ip': `192.0.2.${turn}`,
    'true-client-ip': `192.0.2.${turn}`,
    'x-client-ip': `192.0.2.${turn}`,
    forwarded: `for=192.0.2.${turn}`,
  });

  it.each<[string, Record<string, string | null>]>([
    ['its own address', {}],
    ['no address', { 'cf-connecting-ip': null }],
    ['one that is not an address', { 'cf-connecting-ip': 'x' }],
  ])('takes no address from what the sender writes: with %s', async (_case, own) => {
    const statuses = [];
    for (let turn = 1; turn <= 7; turn += 1) {
      // A new instance each time: it is the count of the database that is tried.
      worker = createWorker({ now: () => now });
      const headers = { ...forged(turn), ...own };
      statuses.push((await signIn('not-the-key-of-the-tests', { headers })).status);
    }

    expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429]);
  });

  it('nor does the count of one instance', async () => {
    const asked = [];
    for (let turn = 1; turn <= 21; turn += 1) {
      queries = 0;
      await signIn('not-the-key-of-the-tests', { headers: forged(turn) });
      asked.push(queries > 0);
    }

    expect(asked).toEqual([...Array<boolean>(20).fill(true), false]);
  });

  it('holds in every instance of the server, and after one is dropped', async () => {
    for (let turn = 0; turn < 5; turn += 1) {
      worker = createWorker({ now: () => now });
      expect((await wrong()).status).toBe(401);
    }

    worker = createWorker({ now: () => now });
    expect((await wrong()).status).toBe(429);
  });

  it('holds when all come at once', async () => {
    const answers = await Promise.all(
      Array.from({ length: 40 }, () => {
        worker = createWorker({ now: () => now });
        return wrong();
      }),
    );

    expect(answers.filter(({ status }) => status === 401)).toHaveLength(5);
    expect(answers.filter(({ status }) => status === 429)).toHaveLength(35);
  });

  it('bounds all the sources together', async () => {
    const statuses = [];
    for (let turn = 0; turn < 60; turn += 1) {
      statuses.push((await wrong(`198.51.100.${turn}`)).status);
    }

    expect(statuses.filter((status) => status === 401)).toHaveLength(50);
    expect(statuses.slice(50)).toEqual(Array(10).fill(429));
    expect((await signIn(KEY, { source: '192.0.2.1' })).status).toBe(429);
    now += 10 * MINUTE;
    expect((await signIn(KEY, { source: '192.0.2.1' })).status).toBe(200);
  });

  it('takes the addresses of one IPv6 network as one, and a wider one with more room', async () => {
    const statuses = [];
    for (let turn = 0; turn < 7; turn += 1) {
      statuses.push((await wrong(`2001:db8:1:200::${turn + 1}`)).status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429]);

    const wider = [];
    for (let turn = 1; turn < 9; turn += 1) {
      wider.push((await wrong(`2001:db8:1:20${turn}::1`)).status);
    }
    expect(wider).toEqual([401, 401, 401, 401, 401, 429, 429, 429]);
  });

  it('does not count what signs in, and lets no session be stopped by the attempts', async () => {
    let cookie = '';
    for (let turn = 0; turn < 12; turn += 1) {
      cookie = await session();
    }
    expect(attempts()).toEqual([]);
    for (let turn = 0; turn < 8; turn += 1) {
      await wrong();
    }

    expect((await ask('/api/moderation/pending', { cookie })).status).toBe(200);
  });

  it('asks nothing of the database for a flood from one source', async () => {
    for (let turn = 0; turn < 20; turn += 1) {
      await wrong();
    }
    queries = 0;

    expect((await wrong()).status).toBe(429);
    expect(queries).toBe(0);
  });

  it('keeps no address, only a digest that tells nothing without the key, and not for long', async () => {
    await wrong();
    const [first] = attempts();
    expect(JSON.stringify(first)).not.toContain(SOURCE);
    env.MODERATION_KEY = OTHER_KEY;
    await wrong();
    const [, second] = attempts();
    expect(second?.source).not.toBe(first?.source);

    now += 11 * MINUTE;
    await wrong('192.0.2.1');
    expect(attempts()).toHaveLength(1);
  });
});

describe('without a session that holds', () => {
  const tampered = (cookie: string, change: (token: string) => string) => {
    const at = cookie.indexOf('=') + 1;
    return cookie.slice(0, at) + change(cookie.slice(at));
  };
  /** The last sign is changed to another of the same kind. */
  const flipped = (token: string) => token.slice(0, -1) + (token.endsWith('0') ? '1' : '0');

  const cases: [string, (cookie: string) => string | undefined][] = [
    ['no cookie', () => undefined],
    ['an empty one', () => 'bivio_moderation='],
    ['another cookie', () => 'other=1'],
    ['a signature changed', (cookie) => tampered(cookie, flipped)],
    ['no signature', (cookie) => tampered(cookie, (token) => token.split('.')[0] as string)],
    ['an empty signature', (cookie) => tampered(cookie, (token) => `${token.split('.')[0]}.`)],
    [
      'a later end',
      (cookie) =>
        tampered(cookie, (token) => {
          const [end, signature] = token.split('.');
          return `${Number(end) + HOUR}.${signature}`;
        }),
    ],
    ['the key itself', () => `bivio_moderation=${KEY}`],
  ];

  it.each(cases)('every route is like an unknown address: %s', async (_case, change) => {
    const id = stored();
    const cookie = change(await session());
    for (const [method, path, body] of ROUTES.slice(1)) {
      const unknown = await whole(await ask('/api/nothing', { method, body }));
      expect(await whole(await ask(path, { method, body, cookie })), `${method} ${path}`).toEqual(
        unknown,
      );
    }
    expect(row(id).status).toBe('pending');
  });

  it('it ends after twelve hours', async () => {
    const cookie = await session();

    now += 12 * HOUR - 1;
    expect((await ask('/api/moderation/pending', { cookie })).status).toBe(200);
    now += 1;
    expect((await ask('/api/moderation/pending', { cookie })).status).toBe(404);
  });

  it('it ends when the key is changed', async () => {
    const cookie = await session();

    env.MODERATION_KEY = OTHER_KEY;

    expect((await ask('/api/moderation/pending', { cookie })).status).toBe(404);
  });

  it('is found among other cookies, and beside a false one of the same name', async () => {
    const cookie = await session();

    for (const sent of [`a=1; ${cookie}; b=2`, `bivio_moderation=1.00; ${cookie}`]) {
      expect((await ask('/api/moderation/pending', { cookie: sent })).status, sent).toBe(200);
    }
  });

  it('is not looked for among hundreds of false ones, each of which would cost', async () => {
    const signing = vi.spyOn(crypto.subtle, 'sign');
    const cookie = Array(300)
      .fill(`bivio_moderation=${now + HOUR}.${'0'.repeat(64)}`)
      .join('; ');

    expect((await ask('/api/moderation/pending', { cookie })).status).toBe(404);

    expect(signing.mock.calls.length).toBeLessThan(40);
  });

  it('is found after any number that could not be one', async () => {
    const cookie = await session();
    const zeros = '0'.repeat(64);
    // Not made as ours, over, or with an end no session can have.
    const never = ['x', `${now}.${zeros}`, `${now + 12 * HOUR + 1}.${zeros}`];
    const before = never.flatMap((one) => Array<string>(30).fill(`bivio_moderation=${one}`));

    const sent = [...before, cookie].join('; ');
    expect((await ask('/api/moderation/pending', { cookie: sent })).status).toBe(200);
  });

  it('signing out takes the cookie away', async () => {
    const cookie = await session();

    const response = await ask('/api/moderation/session', { method: 'DELETE', cookie });

    expect(response.status).toBe(200);
    const cleared = response.headers.getSetCookie();
    expect(cleared).toHaveLength(2);
    [
      [/^bivio_moderation=;/, 'Path=/api/moderation'] as const,
      [/^bivio_reading=;/, 'Path=/new-books'] as const,
    ].forEach(([name, path], index) => {
      expect(cleared[index]).toMatch(name);
      for (const part of ['Max-Age=0', path, 'HttpOnly', 'Secure']) {
        expect(cleared[index]).toContain(part);
      }
    });
  });
});

describe('with a session', () => {
  it('changes nothing by reading', async () => {
    const id = stored();
    const cookie = await session();

    for (const path of [`items/${id}`, `items/${id}?action=approve`, 'session']) {
      expect((await ask(`/api/moderation/${path}`, { cookie })).status, path).toBe(404);
    }

    expect(row(id).status).toBe('pending');
  });

  it('lists what waits, the oldest first, with all there is to judge it by', async () => {
    const cookie = await session();
    const first = stored({ text: '<b>Bello</b>', name: 'Zoë', spoiler: 1 });
    const parent = post({ status: 'approved', name: 'Bo', text: 'Chi lo sa?' });
    const answer = reply(parent, { text: 'Io!', language: 'en' });

    expect(await list('pending', cookie)).toEqual({
      items: [
        {
          id: first,
          book: BOOK,
          kind: 'review',
          stars: 4,
          language: 'it',
          sent: '2026-12-30T08:15:00.000Z',
          name: 'Zoë',
          text: '<b>Bello</b>',
          spoiler: true,
          unusual: 'U+00EB',
          likeAuthor: false,
        },
        {
          id: answer,
          book: BOOK,
          kind: 'reply',
          language: 'en',
          sent: '2026-12-30T08:15:00.000Z',
          name: 'Ada',
          text: 'Io!',
          spoiler: false,
          likeAuthor: false,
          parent: { name: 'Bo', text: 'Chi lo sa?', shown: true },
        },
      ],
      more: false,
    });
  });

  it('marks a name close to one kept aside, those of the configuration too', async () => {
    env.RESERVED_NAMES = 'Ombretta';
    const cookie = await session();
    stored({ name: 'Mircosa' });
    stored({ name: 'Ombrette' });
    stored({ name: 'Ada' });

    const { items } = await list('pending', cookie);

    expect(items.map(({ likeAuthor }) => likeAuthor)).toEqual([true, true, false]);
  });

  it('says when the message a reply answers is no longer shown', async () => {
    const cookie = await session();
    reply(post({ status: 'removed', text: '', name: '' }));

    expect((await list('pending', cookie)).items[0]?.parent).toEqual({
      name: '',
      text: '',
      shown: false,
    });
  });

  it('gives a hundred at a time, and says that there are more', async () => {
    const cookie = await session();
    for (let index = 0; index < 100; index += 1) {
      stored();
      stored({ status: 'approved' });
    }
    for (const of of ['pending', 'published'] as const) {
      const { items, more } = await list(of, cookie);
      expect([items.length, more], of).toEqual([100, false]);
    }

    stored();
    stored({ status: 'approved' });

    for (const of of ['pending', 'published'] as const) {
      const { items, more } = await list(of, cookie);
      expect([items.length, more], of).toEqual([100, true]);
    }
  });

  it('lists what has been published, the newest first, and nothing else', async () => {
    const cookie = await session();
    const [older, newer] = [stored({ status: 'approved' }), stored({ status: 'approved' })];
    stored();
    stored({ status: 'rejected', text: '', name: '' });
    stored({ status: 'removed', text: '', name: '' });

    expect((await list('published', cookie)).items.map(({ id }) => id)).toEqual([newer, older]);
  });

  it('publishes, and the site shows it', async () => {
    const cookie = await session();
    const id = stored();

    const response = await act(id, { action: 'approve' }, { cookie });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ changed: [id] });
    expect(row(id)).toEqual({ status: 'approved', text: 'Bello.', name: 'Ada', spoiler: 0 });
    expect(await (await ask(`/api/books/${BOOK}/reviews`)).json()).toMatchObject({
      items: [{ id }],
    });
  });

  it('refuses, erasing the text and the name', async () => {
    const cookie = await session();
    const id = stored();

    expect(await (await act(id, { action: 'reject' }, { cookie })).json()).toEqual({
      changed: [id],
    });

    expect(row(id)).toEqual({ status: 'rejected', text: '', name: '', spoiler: 0 });
  });

  it('takes down a post with its replies, erasing them, and no other', async () => {
    const cookie = await session();
    const parent = post({ status: 'approved' });
    const [shown, waiting] = [reply(parent, { status: 'approved' }), reply(parent)];
    const other = post({ status: 'approved' });

    const response = await act(parent, { action: 'remove' }, { cookie });

    expect(await response.json()).toEqual({ changed: [parent, shown, waiting] });
    for (const id of [parent, shown, waiting]) {
      expect(row(id)).toEqual({ status: 'removed', text: '', name: '', spoiler: 0 });
    }
    expect(row(other).status).toBe('approved');
  });

  it('marks as giving the story away, and takes the mark back', async () => {
    const cookie = await session();
    const [waiting, shown] = [stored(), stored({ status: 'approved' })];

    for (const id of [waiting, shown]) {
      const before = row(id);
      expect((await act(id, { action: 'spoiler' }, { cookie })).status).toBe(200);
      expect(row(id)).toEqual({ ...before, spoiler: 1 });
      expect((await act(id, { action: 'spoiler', off: true }, { cookie })).status).toBe(200);
      expect(row(id)).toEqual(before);
    }
  });

  it.each(['approve', 'reject', 'remove'])('does not %s twice', async (action) => {
    const cookie = await session();
    const id = stored();
    expect((await act(id, { action }, { cookie })).status).toBe(200);
    const after = row(id);

    const again = await act(id, { action }, { cookie });

    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: 'unchanged' });
    expect(row(id)).toEqual(after);
  });

  it.each([
    ['approve', 'rejected'],
    ['approve', 'removed'],
    ['reject', 'approved'],
    ['reject', 'removed'],
    ['remove', 'rejected'],
    ['spoiler', 'rejected'],
    ['spoiler', 'removed'],
  ])('does not %s what is %s', async (action, status) => {
    const cookie = await session();
    const id = stored({ status });

    expect((await act(id, { action }, { cookie })).status).toBe(409);
    expect(row(id)).toMatchObject({ status, spoiler: 0 });
  });

  it('does not publish a reply to a post that is not shown', async () => {
    const cookie = await session();
    const id = reply(post());

    expect((await act(id, { action: 'approve' }, { cookie })).status).toBe(409);
    expect(row(id).status).toBe('pending');
  });

  it('changes nothing for an id that is not there', async () => {
    const cookie = await session();

    expect((await act(99, { action: 'approve' }, { cookie })).status).toBe(409);
  });

  it.each(['0', '-1', '1.5', 'x', '1%20OR%201=1', '1/2', '9'.repeat(40), ''])(
    'knows no address for the id "%s"',
    async (id) => {
      const waiting = stored();
      const cookie = await session();

      expect((await act(id, { action: 'reject' }, { cookie })).status).toBe(404);
      expect(row(waiting).status).toBe('pending');
    },
  );

  it.each<[string, unknown]>([
    ['an unknown action', { action: 'publish' }],
    ['a name that every object has', { action: 'constructor' }],
    ['no action', {}],
    ['taking back what is no mark', { action: 'approve', off: true }],
    ['a field more', { action: 'approve', all: true }],
    ['broken JSON', '{'],
  ])('refuses %s', async (_case, body) => {
    const id = stored();
    const cookie = await session();

    const response = await act(id, body, { cookie });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'invalid' });
    expect(row(id).status).toBe('pending');
  });

  it('takes an action only as JSON', async () => {
    const id = stored();
    const cookie = await session();

    const headers = { 'content-type': 'text/plain' };
    expect((await act(id, { action: 'reject' }, { cookie, headers })).status).toBe(415);
    expect(row(id).status).toBe('pending');
  });
});
