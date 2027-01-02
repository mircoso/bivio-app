// @vitest-environment node
/**
 * The worker in the runtime it is published to (workerd), with its database and its files, by
 * Wrangler's test server. The app itself is stood in for by a folder of a few files.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestHarness } from 'wrangler';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hostingOf } from '../../scripts/hosting';
import { indexOf } from './index-of';

const app = fileURLToPath(new URL('../..', import.meta.url));
const BOOK = 'glasshouse-night';

let folder: string;
let server: ReturnType<typeof createTestHarness>;
let origin: string;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'bivio-worker-'));
  const files = join(folder, 'dist');
  await mkdir(join(files, 'new-books'), { recursive: true });
  await writeFile(join(files, 'index.html'), '<!doctype html><title>the app</title>');
  await writeFile(join(files, 'libro-a-book.html'), '<!doctype html><title>a book</title>');
  await writeFile(join(files, '404.html'), '<!doctype html><title>no page</title>');
  await writeFile(join(files, 'sw.js'), '// the worker of the page');
  await writeFile(
    join(files, 'new-books', 'index.json'),
    JSON.stringify(indexOf({ [BOOK]: true, 'for-the-small': false })),
  );
  await writeFile(join(files, '_headers'), await readFile(join(app, 'public', '_headers')));
  // Writing is open here, whatever the published configuration says: it has its own tests.
  const config = { ...hostingOf(app, files), vars: { SUBMISSIONS_PAUSED: 'no' } };
  server = createTestHarness({ workers: [{ config }] });
  origin = (await server.listen()).url.origin;
  await server.getWorker().applyD1Migrations('DB');
}, 120_000);

afterAll(async () => {
  await server?.close();
  await rm(folder, { recursive: true, force: true });
}, 60_000);

const ask = (path: string, init?: RequestInit) => fetch(`${origin}${path}`, init);

/** `X-Robots-Tag` of an address asked for under a host: `fetch` does not let one be chosen. */
const robotsHeader = (host: string, path: string) =>
  new Promise<string | string[] | undefined>((resolve, reject) => {
    get(`${origin}${path}`, { headers: { host } }, (response) => {
      response.resume();
      resolve(response.headers['x-robots-tag']);
    }).on('error', reject);
  });

function send(body: unknown, headers: Record<string, string> = {}, book = BOOK) {
  return ask(`/api/books/${book}/opinions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

/** Each source has its own turns. */
let sources = 0;
const source = () => ({ 'cf-connecting-ip': `198.51.100.${(sources += 1)}` });

const approve = async (id: number) => {
  const { DB } = (await server.getWorker().getEnv()) as unknown as { DB: D1 };
  await DB.prepare("UPDATE opinions SET status = 'approved' WHERE id = ?").bind(id).run();
};
interface D1 {
  prepare: (query: string) => {
    bind: (...values: unknown[]) => {
      run: () => Promise<unknown>;
      all: () => Promise<{ results: Record<string, unknown>[] }>;
    };
  };
}
const rows = async () => {
  const { DB } = (await server.getWorker().getEnv()) as unknown as { DB: D1 };
  return (await DB.prepare('SELECT * FROM opinions ORDER BY id').bind().all()).results;
};

describe('the files, behind the worker', () => {
  it('are served as they are, with their headers', async () => {
    const page = await ask('/');
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('the app');
    expect(page.headers.get('cache-control')).toBe('no-cache');
    expect((await ask('/sw.js')).headers.get('cache-control')).toBe('no-cache');
  });

  // Over a real connection, which passes the server of the files as a visit does: asked of the worker
  // itself, it would add the header on its own and the rule of `_headers` would go untried.
  it.each(['/', '/libro-a-book', '/new-books/a-file'])(
    'are not to be indexed at an address on workers.dev: %s',
    async (path) => {
      expect(await robotsHeader('bivio.someone.workers.dev', path)).toBe('noindex');
      expect(await robotsHeader('bivio.mircoso.com', path)).toBeUndefined();
    },
  );

  it.each<[string, Record<string, string>]>([
    ['asked for by a script', { 'sec-fetch-mode': 'cors' }],
    ['gone to', { 'sec-fetch-mode': 'navigate', accept: 'text/html' }],
  ])('are answered as missing when there are none, %s', async (_case, headers) => {
    const response = await ask('/books/nothing.json', { headers });

    expect(response.status).toBe(404);
    expect(await response.text()).toContain('no page');
    expect(response.headers.get('content-type')).toContain('text/html');
  });
});

describe('the service, in the runtime', () => {
  it('takes a review, shows it once approved, with the average', async () => {
    const review = {
      kind: 'review',
      stars: 5,
      text: 'Sehr gut',
      name: 'Zoë',
      language: 'de',
      adult: true,
    };

    const sent = await send(review, source());

    expect(sent.status).toBe(202);
    expect(sent.headers.get('cache-control')).toBe('no-store');
    expect(await (await ask(`/api/books/${BOOK}/reviews`)).json()).toMatchObject({ items: [] });
    await approve(1);
    expect(await (await ask(`/api/books/${BOOK}/reviews`)).json()).toMatchObject({
      rating: { average: 5, count: 1 },
      items: [{ name: 'Zoë', text: 'Sehr gut', stars: 5 }],
    });
    expect(await (await ask('/api/ratings')).json()).toEqual({
      ratings: { [BOOK]: { average: 5, count: 1 } },
    });
  });

  it('takes a post, and a reply once the post is approved', async () => {
    const post = { kind: 'post', text: 'Domanda', name: 'Ada', language: 'it', adult: true };
    await send(post, source());
    const id = (await rows()).at(-1)?.id as number;
    const reply = { ...post, kind: 'reply', parent: id, text: 'Risposta' };
    expect((await send(reply, source())).status).toBe(409);

    await approve(id);
    expect((await send(reply, source())).status).toBe(202);
    await approve((await rows()).at(-1)?.id as number);

    expect(await (await ask(`/api/books/${BOOK}/posts`)).json()).toMatchObject({
      items: [{ text: 'Domanda', replies: [{ text: 'Risposta' }] }],
    });
  });

  it.each<[string, unknown, Record<string, string>, number]>([
    [
      'a text too long',
      { kind: 'post', text: 'a'.repeat(1001), name: 'A', language: 'it', adult: true },
      {},
      400,
    ],
    ['a huge body', `{"text":"${'a'.repeat(100_000)}"}`, {}, 413],
    ['broken JSON', '{', {}, 400],
    ['another content type', '{}', { 'content-type': 'text/plain' }, 415],
    ['another origin', '{}', { origin: 'https://evil.example' }, 403],
  ])('refuses %s, and keeps nothing', async (_case, body, headers, status) => {
    const before = (await rows()).length;

    expect((await send(body, { ...source(), ...headers })).status).toBe(status);

    expect(await rows()).toHaveLength(before);
  });

  it('keeps markup and the marks of a query as the text they are', async () => {
    const text = "<img src=x onerror=alert(1)> '); DROP TABLE opinions; --";

    expect(
      (await send({ kind: 'post', text, name: 'A', language: 'en', adult: true }, source())).status,
    ).toBe(202);

    expect((await rows()).at(-1)).toMatchObject({ text, status: 'pending' });
  });

  it.each(['nope', '..%2F..%2Fetc', '%2e%2e%2fnew-books%2findex.json', "x'%20OR%201=1--"])(
    'knows no book %s',
    async (book) => {
      expect((await ask(`/api/books/${book}/reviews`)).status).toBe(404);
      const post = { kind: 'post', text: 'x', name: 'A', language: 'it', adult: true };
      expect((await send(post, source(), book)).status).toBe(404);
    },
  );

  it('takes nothing for a book for young children', async () => {
    const post = { kind: 'post', text: 'x', name: 'A', language: 'it', adult: true };

    expect((await send(post, source(), 'for-the-small')).status).toBe(403);
    expect((await ask('/api/books/for-the-small/reviews')).status).toBe(200);
  });

  it('refuses a burst from one source', async () => {
    const from = source();
    const statuses = [];
    for (let index = 0; index < 8; index += 1) {
      const post = { kind: 'post', text: `n${index}`, name: 'A', language: 'it', adult: true };
      statuses.push((await send(post, from)).status);
    }

    expect(statuses).toEqual([202, 202, 202, 202, 202, 429, 429, 429]);
  });

  it('keeps to the bound of the hour when hundreds send at once', async () => {
    const answers = await Promise.all(
      Array.from({ length: 200 }, (_, index) =>
        send(
          { kind: 'post', text: `insieme ${index}`, name: 'A', language: 'it', adult: true },
          { 'cf-connecting-ip': `203.0.113.${index}` },
        ),
      ),
    );

    // Those of the tests before count too.
    expect((await rows()).length).toBeLessThanOrEqual(60);
    expect(answers.filter(({ status }) => status === 429).length).toBeGreaterThanOrEqual(140);
    expect(answers.every(({ status }) => status === 202 || status === 429)).toBe(true);
  }, 60_000);

  it('has no route that moderates, where no key has been set', async () => {
    for (const path of [
      '/api/admin',
      '/api/moderate',
      `/api/books/${BOOK}/pending`,
      '/api/moderation/session',
      '/api/moderation/items/1',
    ]) {
      expect((await ask(path, { method: 'POST' })).status, path).toBe(404);
    }
  });
});
