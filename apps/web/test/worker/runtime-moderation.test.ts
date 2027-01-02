// @vitest-environment node
/**
 * The moderation page and its routes in the runtime they are published to (workerd), with the
 * hosting of the files as it is configured: once with the key set, and once without.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request as ask } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestHarness } from 'wrangler';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hostingOf } from '../../scripts/hosting';
import { codeAt, seedOf, STEP_MS } from '../../worker/totp';
import { indexOf } from './index-of';

const app = fileURLToPath(new URL('../..', import.meta.url));
/** Made up for these tests: it opens nothing. */
const KEY = 'a-made-up-key-of-the-tests';
const TOTP = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const code = () =>
  codeAt(seedOf(TOTP) as Uint8Array<ArrayBuffer>, Math.floor(Date.now() / STEP_MS));

let folder: string;
const servers: ReturnType<typeof createTestHarness>[] = [];
let withKey: string;
let without: string;
/** With the key and not the secret of the codes. */
let keyAlone: string;

async function start(vars: Record<string, string>): Promise<string> {
  const config = { ...hostingOf(app, join(folder, 'dist')), vars };
  const server = createTestHarness({ workers: [{ config }] });
  servers.push(server);
  const { origin } = (await server.listen()).url;
  await server.getWorker().applyD1Migrations('DB');
  return origin;
}

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'bivio-moderation-'));
  const files = join(folder, 'dist');
  await mkdir(join(files, 'new-books'), { recursive: true });
  await writeFile(join(files, 'index.html'), '<!doctype html><title>the app</title>');
  await writeFile(join(files, '404.html'), '<!doctype html><title>no page</title>');
  await writeFile(join(files, 'moderation.html'), '<!doctype html><title>the page</title>');
  await writeFile(
    join(files, 'new-books', 'index.json'),
    JSON.stringify(indexOf({ 'glasshouse-night': true })),
  );
  withKey = await start({ MODERATION_KEY: KEY, MODERATION_TOTP: TOTP });
  keyAlone = await start({ MODERATION_KEY: KEY });
  without = await start({});
}, 120_000);

afterAll(async () => {
  await Promise.all(servers.map((server) => server.close()));
  await rm(folder, { recursive: true, force: true });
}, 60_000);

/** The address as it is written: `fetch` would tidy it. */
const get = (origin: string, path: string, sent: Record<string, string> = {}) =>
  new Promise<{ status: number; headers: Record<string, unknown>; body: string }>(
    (resolve, reject) => {
      ask(origin, { path, headers: sent }, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (part: string) => (body += part));
        response.on('end', () => {
          const headers = { ...response.headers };
          delete headers.date;
          resolve({ status: response.statusCode as number, headers, body });
        });
      })
        .on('error', reject)
        .end();
    },
  );

const NAVIGATING = { 'sec-fetch-mode': 'navigate', accept: 'text/html' };

/** Other ways to write the address of the file the build has. */
const WRITTEN = [
  '/moderation.html',
  '/moderation/',
  '/moderation/index.html',
  '/%6doderation',
  '/%6Doderation.html',
  '//moderation',
  '/x/../moderation.html',
  '/./moderation',
];

describe('the page', () => {
  it.each(['/moderazione', '/moderation'])('is served at %s once the key is set', async (path) => {
    const page = await get(withKey, path, NAVIGATING);

    expect(page.status).toBe(200);
    expect(page.body).toContain('the page');
    expect(page.headers).toMatchObject({
      'x-robots-tag': 'noindex, nofollow',
      'cache-control': 'no-store',
    });
  });

  it.each(['/moderazione', '/moderation', ...WRITTEN])(
    'is not there without it, like any address that is not: %s',
    async (path) => {
      for (const headers of [{}, NAVIGATING]) {
        const { status, body } = await get(without, path, headers);

        expect(body).not.toContain('the page');
        expect(status).not.toBe(200);
      }
    },
  );

  // The hosting of the files sends these to the plain address, whoever asks: that a build has the
  // page is no secret, that its key is set or not is.
  it.each(['/%6doderation', '/%6Doderation.html', '//moderation'])(
    'is not told to be open or closed by the address %s',
    async (path) => {
      expect(await get(without, path, NAVIGATING)).toEqual(await get(withKey, path, NAVIGATING));
    },
  );

  it('is answered as an address that is not there, to the last header', async () => {
    const nothing = await get(without, '/nothing', NAVIGATING);

    expect(nothing.status).toBe(404);
    for (const path of ['/moderazione', '/moderation', '/moderation.html']) {
      expect(await get(without, path, NAVIGATING), path).toEqual(nothing);
    }
  });
});

describe('over a connection that is not encrypted, at the name of the site', () => {
  const host = 'bivio.mircoso.com';

  it('the page sends to the encrypted one', async () => {
    const page = await get(withKey, '/moderazione', { ...NAVIGATING, host });

    expect(page.status).toBe(301);
    // The local server puts its own scheme in the addresses it passes on: which one the worker
    // gives is tried in `moderation.test.ts`.
    expect(page.headers.location).toMatch(new RegExp(`^https?://${host}/moderazione$`));
    expect(page.body).not.toContain('the page');
  });

  it('the key is not taken', async () => {
    const sent = JSON.stringify({ key: KEY, code: await code() });
    const { status, headers } = await new Promise<{ status: number; headers: object }>(
      (resolve, reject) => {
        ask(
          withKey,
          {
            method: 'POST',
            path: '/api/moderation/session',
            headers: { host, origin: `http://${host}`, 'content-type': 'application/json' },
          },
          (response) => {
            response.resume();
            resolve({ status: response.statusCode as number, headers: response.headers });
          },
        )
          .on('error', reject)
          .end(sent);
      },
    );

    expect(status).toBe(404);
    expect(headers).not.toHaveProperty('set-cookie');
  });
});

describe('the routes', () => {
  const session = async (origin: string, key: string, source = '198.51.100.1') =>
    fetch(`${origin}/api/moderation/session`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin, 'cf-connecting-ip': source },
      body: JSON.stringify({ key, code: await code() }),
    });

  it('take the key, list what waits and act on it, on the real database', async () => {
    const sent = await fetch(`${withKey}/api/books/glasshouse-night/opinions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: withKey },
      body: JSON.stringify({
        kind: 'review',
        stars: 5,
        text: 'Sì',
        name: 'Zoë',
        language: 'it',
        adult: true,
      }),
    });
    expect(sent.status).toBe(202);

    const opened = await session(withKey, KEY);
    expect(opened.status).toBe(200);
    const cookie = (opened.headers.get('set-cookie') as string).split(';')[0] as string;
    const pending = await fetch(`${withKey}/api/moderation/pending`, { headers: { cookie } });
    expect(await pending.json()).toMatchObject({
      items: [{ id: 1, name: 'Zoë', text: 'Sì', stars: 5 }],
      more: false,
    });
    const act = (action: string) =>
      fetch(`${withKey}/api/moderation/items/1`, {
        method: 'POST',
        headers: { cookie, origin: withKey, 'content-type': 'application/json' },
        body: JSON.stringify({ action }),
      });
    expect(await (await act('approve')).json()).toEqual({ changed: [1] });
    expect((await act('approve')).status).toBe(409);
    const shown = await fetch(`${withKey}/api/books/glasshouse-night/reviews`);
    expect(await shown.json()).toMatchObject({ items: [{ id: 1 }] });
    expect(await (await act('remove')).json()).toEqual({ changed: [1] });
  });

  it('take a code once, however many come at once', async () => {
    // The code of the step after: the test before may have used that of now.
    const next = await codeAt(
      seedOf(TOTP) as Uint8Array<ArrayBuffer>,
      Math.floor(Date.now() / STEP_MS) + 1,
    );
    const answers = await Promise.all(
      Array.from({ length: 10 }, (_, turn) =>
        fetch(`${withKey}/api/moderation/session`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: withKey,
            'cf-connecting-ip': `203.0.113.${turn}`,
          },
          body: JSON.stringify({ key: KEY, code: next }),
        }),
      ),
    );

    expect(answers.map(({ status }) => status).sort()).toEqual([
      200,
      ...Array<number>(9).fill(401),
    ]);
  });

  it('stop a source after five wrong keys, however many come at once', async () => {
    const answers = await Promise.all(
      Array.from({ length: 12 }, () => session(withKey, 'a-wrong-key', '198.51.100.2')),
    );

    expect(answers.map(({ status }) => status).sort()).toEqual([
      ...Array<number>(5).fill(401),
      ...Array<number>(7).fill(429),
    ]);
    expect((await session(withKey, KEY, '198.51.100.2')).status).toBe(429);
  });

  it('are not opened by the key alone where the codes have no secret', async () => {
    expect((await session(keyAlone, KEY)).status).toBe(404);
    expect((await get(keyAlone, '/moderazione', NAVIGATING)).status).toBe(404);
  });

  it('are not there without the key', async () => {
    for (const path of ['session', 'pending', 'published', 'items/1']) {
      for (const method of ['GET', 'POST', 'DELETE']) {
        const response = await fetch(`${without}/api/moderation/${path}`, {
          method,
          headers: { origin: without },
        });
        expect(response.status, `${method} ${path}`).toBe(404);
        expect(await response.json()).toEqual({ error: 'unknown' });
      }
    }
  });
});
