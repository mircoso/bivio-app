// @vitest-environment node
/**
 * The books that wait in the runtime they are published to (workerd), with the hosting of the files
 * as it is configured: that no way of writing an address has the hosting give a file by itself.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request as ask } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestHarness } from 'wrangler';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hostingOf } from '../../scripts/hosting';
import { openedSession, READING, secretsOf, type Secrets } from '../../worker/session';
import { draftOf, indexOf } from './index-of';

const app = fileURLToPath(new URL('../..', import.meta.url));
/** Made up for these tests: they open nothing. */
const vars = {
  MODERATION_KEY: 'a-made-up-key-of-the-tests',
  MODERATION_TOTP: 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
};
/** In each file of the book that waits, and in the index. */
const SECRET = 'attic-light';
const FILES: Record<string, string> = {
  'index.html': '<!doctype html><title>the app</title>',
  '404.html': '<!doctype html><title>no page</title>',
  'assets/a.js': '// of the app',
  'new-books/index.json': JSON.stringify(indexOf({ 'glasshouse-night': true }, draftOf(SECRET))),
  'new-books/shelf.json': '{}',
  [`new-books/${SECRET}/B00k.json`]: `"${SECRET}"`,
  [`new-books/${SECRET}/img/P1cture.svg`]: `<svg><!-- ${SECRET} --></svg>`,
};

let folder: string;
let server: ReturnType<typeof createTestHarness>;
let origin: string;
let cookie: string;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'bivio-books-'));
  for (const [path, content] of Object.entries(FILES)) {
    const file = join(folder, 'dist', path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  server = createTestHarness({
    workers: [{ config: { ...hostingOf(app, join(folder, 'dist')), vars } }],
  });
  origin = (await server.listen()).url.origin;
  await server.getWorker().applyD1Migrations('DB');
  const opened = await openedSession(
    secretsOf(vars as unknown as Parameters<typeof secretsOf>[0]) as Secrets,
    Date.now(),
    READING,
  );
  cookie = opened.split(';')[0] as string;
}, 120_000);

afterAll(async () => {
  await server?.close();
  await rm(folder, { recursive: true, force: true });
}, 60_000);

/** The address as it is written: `fetch` would tidy it. */
const get = (path: string, headers: Record<string, string> = {}, method = 'GET') =>
  new Promise<{ status: number; headers: Record<string, unknown>; body: string }>(
    (resolve, reject) => {
      ask(origin, { path, headers, method }, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (part: string) => (body += part));
        response.on('end', () => {
          const had = { ...response.headers };
          delete had.date;
          resolve({ status: response.statusCode as number, headers: had, body });
        });
      })
        .on('error', reject)
        .end();
    },
  );

const BOOK = `${SECRET}/B00k.json`;
const WRITTEN = [
  `/new-books/${BOOK}`,
  `/new-books/${SECRET}/img/P1cture.svg`,
  `/%6eew-books/${BOOK}`,
  `/new-books%2F${SECRET}%2FB00k.json`,
  `/new-books/${SECRET}%2FB00k.json`,
  `/new-books/%61ttic-light/B00k.json`,
  `//new-books/${BOOK}`,
  `/x/../new-books/${BOOK}`,
  `/x/%2e%2e/new-books/${BOOK}`,
  `/x/..%2fnew-books/${BOOK}`,
  `/assets/..%2fnew-books/${BOOK}`,
  `/assets/%2e%2e%2fnew-books%2findex.json`,
  '/assets/..%5cnew-books%5cindex.json',
  '/assets/..\\new-books\\index.json',
  // Those where the worker answers, and might pass on what it is asked.
  `/api/..%2fnew-books/${BOOK}`,
  `/moderation/..%2fnew-books/${BOOK}`,
  `/moderation%2f..%2fnew-books%2findex.json`,
  `/moderazione..%2fnew-books/${BOOK}`,
  '/New-Books/index.json',
  '/NEW-BOOKS/INDEX.JSON',
  '/%256eew-books/index.json',
  '/./new-books/index.json',
  '/.%2fnew-books/index.json',
  '/new-books;/index.json',
  '/%5cnew-books/index.json',
  '/%2fnew-books/index.json',
  '/new-books/index.json',
  '/new-books/index',
  `/new-books/${SECRET}/B00k`,
  '/new-books/./index.json',
  '/new-books//index.json',
  '/new-books/index.json/',
  '/new-books/index.json?x=1',
  '/new-books',
  '/new-books/',
];

describe('a book that waits, in the hosting of the files', () => {
  it.each(WRITTEN)('is given to nobody else at %s', async (path) => {
    for (const method of ['GET', 'HEAD', 'POST']) {
      for (const headers of [{}, { 'sec-fetch-mode': 'navigate', accept: 'text/html' }]) {
        const { status, body } = await get(path, headers, method);

        expect(status, method).not.toBe(200);
        expect(body).not.toContain(SECRET);
      }
    }
  });

  // One that is not there, written in the same way, must be answered in the same way.
  it.each(WRITTEN.filter((path) => path.includes(SECRET)))(
    'is not told from none by %s',
    async (path) => {
      const other = (text: string) => text.replaceAll(SECRET, 'other-light');
      const [there, none] = [await get(path), await get(other(path))];

      expect(JSON.parse(other(JSON.stringify(there)))).toEqual(none);
    },
  );

  it('is not told from none by a part of it that is asked for, or by a file already had', async () => {
    for (const headers of [{ range: 'bytes=0-3' }, { 'if-none-match': '*' }] as const) {
      expect(await get(`/new-books/${BOOK}`, headers)).toEqual(
        await get('/new-books/none/B00k.json', headers),
      );
    }
  });

  it('is read by its administrator', async () => {
    const { status, body, headers } = await get(`/new-books/${BOOK}`, { cookie });

    expect(status).toBe(200);
    expect(body).toContain(SECRET);
    expect(headers['cache-control']).toBe('private, no-store');
  });

  it('is given to everyone once it is published, and by nobody kept without asking', async () => {
    const { DB } = (await server.getWorker().getEnv()) as unknown as {
      DB: { prepare: (sql: string) => { run: () => Promise<unknown> } };
    };
    await DB.prepare(
      `INSERT INTO books (id, state, changed_at) VALUES ('${SECRET}', 'public', 'x')`,
    ).run();

    const { status, headers } = await get(`/new-books/${BOOK}`);
    expect(status).toBe(200);
    expect(headers['cache-control']).toBe('public, max-age=0, must-revalidate');
    const again = await get(`/new-books/${BOOK}`, { 'if-none-match': String(headers.etag) });
    expect(again.status).toBe(304);
    expect(JSON.parse((await get('/new-books/shelf.json')).body)).toMatchObject({
      add: [{ id: SECRET }],
    });

    await DB.prepare('DELETE FROM books').run();
    // Who had it is told that it is not there, and not that it has not changed.
    const withdrawn = await get(`/new-books/${BOOK}`, { 'if-none-match': String(headers.etag) });
    expect(withdrawn.status).toBe(404);
  });
});
