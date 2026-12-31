/**
 * The service worker: keeps the whole of the app for reading with no network, and the books a
 * reader has opened, apart. A new version waits until the reader asks for it: see
 * `src/pwa/updates.ts`.
 */
import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import library from 'virtual:bivio/library';
import { BOOKS_CACHE, carry, dropStale, isCarried, kept } from './books/kept';
import { filesOf } from './books/library';
import { createRequests } from './books/requests';

declare const self: ServiceWorkerGlobalScope & typeof globalThis;

const books = filesOf(library);
const { scope } = self.registration;
const requests = createRequests((input, init) => fetch(input, init));
/** Past what the browser has set aside: a "not found" it remembers is not a book. */
const fetcher = (url: string) => requests.fetch(url, { cache: 'reload' });
const openBooks = () => self.caches.open(BOOKS_CACHE);

self.addEventListener('message', (event) => {
  const type = (event.data as { type?: unknown } | null)?.type;
  if (type === 'SKIP_WAITING') {
    void self.skipWaiting();
  } else if (type === 'RELEASE') {
    // A new version is wanted: this one cannot leave while it still waits for the network.
    requests.release();
  } else if (type === 'WINDOWS') {
    event.waitUntil(
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((open) =>
          event.ports[0]?.postMessage(open.filter(({ url }) => url.startsWith(scope)).length),
        ),
    );
  }
});
// Takes charge of the first visit at once, so that it can go offline without a reload.
clientsClaim();

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await openBooks();
      // An app that kept every book in its own list of files: none may be lost in the change.
      const everything = self.registration.active !== null && !(await isCarried(cache, scope));
      await carry(cache, books, { base: scope, fetcher, everything });
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(openBooks().then((cache) => dropStale(cache, books, scope)));
});

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
// The routes of the server (`worker/`) and the moderation page are not the app's: nothing of them is
// answered or kept here.
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('index.html'), {
    denylist: [
      new RegExp(`^${new URL(scope).pathname}(api/|(moderation|moderazione)(\\.html)?/?(\\?|$))`),
    ],
  }),
);
registerRoute(
  ({ url }) => [`${scope}books/`, `${scope}assets/img/`].some((from) => url.href.startsWith(from)),
  async ({ request }) => (await kept(await openBooks(), request.url)) ?? requests.fetch(request),
);
