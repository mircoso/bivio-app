/*
 * Bivio - digital gamebooks in your browser.
 * Copyright (C) 2026 Mirco Solato
 * Licensed under the GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later). See LICENSE.
 */
import '@fontsource-variable/literata';
import '@fontsource/alegreya-sans/400.css';
import '@fontsource/alegreya-sans/700.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import library from 'virtual:bivio/library';
import { createShelf } from './books/shelf';
import { createRequests } from './books/requests';
import { deferredCounter } from './counter/deferred';
import { createPreference } from './counter/preference';
import { counterSettings, countsOn } from './counter/settings';
import { seedSource } from './game/seed';
import {
  browserCaches,
  browserDatabase,
  browserKeyValueStore,
  browserWorkers,
} from './platform/storage';
import { createInstall, isIos, isStandalone } from './pwa/install';
import { createUpdates } from './pwa/updates';
import { createOpinions, opinionsEnabled } from './opinions/client';
import { openIndexedDbStore } from './saves/indexeddb';
import { createDonation } from './support/donation';
import './styles.css';
import { App } from './ui/App';

const container = document.getElementById('root');
if (!container) {
  throw new Error('Missing #root element');
}

// Only builds made for automated tests honour a seed given in the address.
const mayFixSeed = import.meta.env.DEV || import.meta.env.MODE === 'e2e';
const newSeed = seedSource(window.location.search, mayFixSeed);

// The development server has no service worker: there is nothing built to keep.
const workers = (import.meta.env.PROD && browserWorkers()) || undefined;
const updates = createUpdates({
  container: workers,
  reload: () => window.location.reload(),
  still: (still) => {
    document.body.inert = still;
  },
  stepAside: () => {
    const { search, hash } = window.location;
    window.location.replace(`./updating.html#0${search}${hash}`);
  },
});
const requests = createRequests((input, init) => fetch(input, init));
const catalogue = createShelf({
  library,
  base: document.baseURI,
  // Past what the browser has set aside: a "not found" it remembers must not stand in for a book.
  fetcher: (url) => requests.fetch(url, { cache: 'reload' }),
  // Kept files are read offline only where a worker serves the app.
  caches: workers ? browserCaches() : null,
});
// Async, so that a browser with no database rejects like one whose database cannot be opened.
const openStore = async () => {
  const database = browserDatabase();
  if (!database) {
    throw new Error('This browser keeps no data for the page');
  }
  return openIndexedDbStore(database, { onOutdated: updates.replaced });
};

const standalone = isStandalone(window);
// Listened to before anything is drawn: the browser may say early that it can install.
const install = createInstall({
  target: window,
  standalone,
  ios: isIos(navigator),
  storage: browserKeyValueStore(),
});

const donation = createDonation({ storage: browserKeyValueStore() });

const settings = counterSettings(import.meta.env.MODE, window);
const storage = browserKeyValueStore();
const preference = createPreference(window, storage);
const counter = deferredCounter({
  active: countsOn(settings, window.location.hostname),
  preference,
  load: () =>
    import('./counter/counter').then(({ createCounter }) =>
      createCounter({ ...settings, window, storage, preference }),
    ),
});
counter.visit(standalone);
window.addEventListener('appinstalled', counter.installed);

// The service of the opinions is on the server the app comes from, under `api/`.
const opinions = opinionsEnabled(import.meta.env.MODE, import.meta.env.VITE_OPINIONS)
  ? createOpinions({
      base: new URL('api/', document.baseURI),
      fetcher: (url, init) => fetch(url, init),
    })
  : undefined;

void updates.register();
// An app left open for days would otherwise never hear of a new version.
const HOUR = 60 * 60 * 1000;
window.setInterval(() => void updates.check(), HOUR);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    void updates.check();
  }
});

// Lets a test tell one build from another.
if (import.meta.env.VITE_BUILD_ID) {
  document.documentElement.dataset.build = import.meta.env.VITE_BUILD_ID;
}

createRoot(container).render(
  <StrictMode>
    <App
      catalogue={catalogue}
      openStore={openStore}
      newSeed={newSeed}
      preferredLanguages={navigator.languages}
      updates={updates}
      install={install}
      donation={donation}
      counter={counter}
      {...(opinions && { opinions })}
    />
  </StrictMode>,
);
