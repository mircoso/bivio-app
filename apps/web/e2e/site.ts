/**
 * A static server the tests can switch to another build, or turn off, which the preview server
 * cannot do.
 */
import { readFile } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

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
  close: () => Promise<void>;
}

export async function startSite(base = '/bivio/', folder = BUILD): Promise<Site> {
  let root = folder;
  const lost = new Set<string>();
  let cut = false;
  const held = new Set<string>();
  let stalled = 0;
  const waiting: ServerResponse[] = [];
  const server = createServer((request, response) => {
    if (cut) {
      request.socket.destroy();
      return;
    }
    const { pathname } = new URL(request.url ?? '/', 'http://127.0.0.1');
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
    readFile(join(root, file)).then(
      (body) => {
        const type = TYPES[extname(file)] ?? 'application/octet-stream';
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
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
