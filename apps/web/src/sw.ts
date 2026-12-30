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

declare const self: ServiceWorkerGlobalScope & typeof globalThis;

const books = filesOf(library);
const { scope } = self.registration;
/** Past what the browser has set aside: a "not found" it remembers is not a book. */
const fetcher = (url: string) => fetch(url, { cache: 'reload' });
const openBooks = () => self.caches.open(BOOKS_CACHE);

self.addEventListener('message', (event) => {
  if ((event.data as { type?: unknown } | null)?.type === 'SKIP_WAITING') {
    void self.skipWaiting();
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
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html')));
registerRoute(
  ({ url }) => [`${scope}books/`, `${scope}assets/img/`].some((from) => url.href.startsWith(from)),
  async ({ request }) => (await kept(await openBooks(), request.url)) ?? fetch(request),
);
