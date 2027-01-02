/**
 * A static server the tests can switch to another build, or turn off, which the preview server
 * cannot do. In a run against the worker it serves each build through it, in the runtime and with
 * the configuration it is published with.
 */
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostingOf } from '../scripts/hosting';
import { turnSql } from '../worker/adverts';
import type { Env } from '../worker/env';

export const BUILD = fileURLToPath(new URL('../dist-e2e', import.meta.url));

const TYPES: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

export interface Site {
  address: string;
  origin: string;
  /** Publishes another folder at the same address. */
  publish: (folder: string) => void;
  /**
   * Answers for a file as if it were not there, with a permission to keep that answer for good: what
   * a hosting can do where the headers it gives to a path go to its 404 too.
   */
  lose: (file: string) => void;
  find: (file: string) => void;
  /** Leaves the requests of a file unanswered, until `answer` for those that come after. */
  stall: (file: string) => void;
  answer: (file: string) => void;
  /** Fails the requests left unanswered so far. */
  refuse: () => void;
  /** How many requests have been left unanswered. */
  stalled: () => number;
  /** While down, every connection is cut as it is when there is no network. */
  down: (cut: boolean) => void;
  /** Sends who asks for a page to its address without `.html`, as Cloudflare does. */
  bare: (names: boolean) => void;
  /** Has the browser tell no page where the reader comes from, as some hostings ask. */
  silent: () => void;
  /** Turns the author's switch of the adverts in the database of the worker. */
  adverts: (state: 'on' | 'off') => Promise<void>;
  close: () => Promise<void>;
}

const APP = fileURLToPath(new URL('..', import.meta.url));

/** A build behind the worker, with an empty database of its own. */
async function startWorker(folder: string) {
  const { createTestHarness } = await import('wrangler');
  const hosting = hostingOf(APP, folder);
  // Those of the other server of the tests: `moderation-page.ts` opens a session with them.
  const vars = {
    ...hosting.vars,
    MODERATION_KEY: process.env.BIVIO_E2E_KEY as string,
    MODERATION_TOTP: process.env.BIVIO_E2E_TOTP as string,
  };
  const server = createTestHarness({ workers: [{ config: { ...hosting, vars } }] });
  await server.listen();
  await server.getWorker().applyD1Migrations('DB');
  return server;
}

/** Passes a request on to the worker as one of this site, and its answer back. */
async function pass(
  worker: Awaited<ReturnType<typeof startWorker>>,
  address: URL,
  base: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (!['host', 'connection', 'content-length', 'accept-encoding'].includes(name)) {
      headers.set(name, String(value));
    }
  }
  const ask = () =>
    worker.fetch(address.href, {
      method: request.method as string,
      headers: Object.fromEntries(headers),
      redirect: 'manual',
      ...(chunks.length > 0 && { body: Buffer.concat(chunks) }),
    });
  // The connection to the runtime is kept open, and now and then it is reset as it is used again.
  // What only reads is asked once more: else the browser would miss a file that the server has, and
  // a new version with one file missing is not installed.
  const answered = await ask().catch((error: unknown) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      throw error;
    }
    return ask();
  });
  const kept = Object.fromEntries(
    [...answered.headers].filter(
      ([name]) => !['content-encoding', 'content-length', 'transfer-encoding'].includes(name),
    ),
  ) as Record<string, string | string[]>;
  // One header for each cookie: joined in one they would be a single cookie.
  if (answered.headers.has('set-cookie')) {
    kept['set-cookie'] = answered.headers.getSetCookie();
  }
  // The hosting sends some addresses to others: those are under the folder too.
  if (typeof kept.location === 'string' && kept.location.startsWith('/')) {
    kept.location = `${base}${kept.location.slice(1)}`;
  }
  response.writeHead(answered.status, kept).end(Buffer.from(await answered.arrayBuffer()));
}

export async function startSite(base = '/bivio/', folder = BUILD): Promise<Site> {
  const behindWorker = process.env.BIVIO_E2E_WORKER === '1';
  const workers = new Map<string, ReturnType<typeof startWorker>>();
  const workerOf = (of: string) => {
    let worker = workers.get(of);
    if (!worker) {
      worker = startWorker(of);
      workers.set(of, worker);
    }
    return worker;
  };
  // Started before the first request, so that it is not what a test waits for.
  if (behindWorker) {
    await workerOf(folder);
  }
  let root = folder;
  const lost = new Set<string>();
  let cut = false;
  let bare = false;
  let silent = false;
  const held = new Set<string>();
  let stalled = 0;
  const waiting: ServerResponse[] = [];
  const server = createServer((request, response) => {
    if (cut) {
      request.socket.destroy();
      return;
    }
    if (silent) {
      response.setHeader('referrer-policy', 'no-referrer');
    }
    const { pathname, search } = new URL(request.url ?? '/', 'http://127.0.0.1');
    const file = normalize(pathname.slice(base.length) || 'index.html');
    if (!pathname.startsWith(base) || file.startsWith('..')) {
      response.writeHead(404).end();
      return;
    }
    if (held.has(file.replaceAll('\\', '/'))) {
      stalled += 1;
      waiting.push(response);
      return;
    }
    if (lost.has(file.replaceAll('\\', '/'))) {
      response.writeHead(404, { 'cache-control': 'public, max-age=31536000, immutable' }).end();
      return;
    }
    if (behindWorker) {
      const address = new URL(`/${pathname.slice(base.length)}${search}`, origin);
      workerOf(root)
        .then((worker) => pass(worker, address, base, request, response))
        .catch((error: unknown) => {
          console.error(error);
          response.destroy();
        });
      return;
    }
    if (bare && file.endsWith('.html') && pathname.endsWith('.html')) {
      response.writeHead(307, { location: pathname.slice(0, -'.html'.length) }).end();
      return;
    }
    const page = bare && !extname(file) ? `${file}.html` : file;
    readFile(join(root, page)).then(
      (body) => {
        const type = TYPES[extname(page)] ?? 'application/octet-stream';
        response.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' }).end(body);
      },
      () => response.writeHead(404).end(),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    origin,
    address: `${origin}${base}`,
    adverts: async (state) => {
      const worker = await workerOf(root);
      const { DB } = (await worker.getWorker().getEnv()) as unknown as Pick<Env, 'DB'>;
      await DB.prepare(turnSql(state)).run();
    },
    publish: (next) => {
      root = next;
    },
    lose: (file) => void lost.add(file),
    find: (file) => void lost.delete(file),
    stall: (file) => void held.add(file),
    answer: (file) => void held.delete(file),
    refuse: () => {
      for (const response of waiting.splice(0)) {
        response.writeHead(503).end();
      }
    },
    stalled: () => stalled,
    down: (value) => {
      cut = value;
      if (value) {
        server.closeAllConnections();
      }
    },
    bare: (names) => {
      bare = names;
    },
    silent: () => {
      silent = true;
    },
    close: async () => {
      await new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      });
      await Promise.all([...workers.values()].map(async (worker) => (await worker).close()));
    },
  };
}
