import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { I18nextProvider } from 'react-i18next';
import type { Catalogue } from '../books/listing';
import type { LiveShelf } from '../books/live';
import { NO_COUNTER, type Counter } from '../counter/deferred';
import { createI18n, FALLBACK_LANGUAGE, uiLanguages } from '../i18n';
import { matchLanguage, preferredLanguage } from '../i18n/match';
import { readPreference, writePreference } from '../i18n/preference';
import type { Opinions } from '../opinions/client';
import type { Install } from '../pwa/install';
import { createUpdates, type Updates } from '../pwa/updates';
import type { SaveStore } from '../saves/store';
import type { Donation } from '../support/donation';
import { trackWrites, type TrackedStore } from '../saves/track';
import { About } from './About';
import { ABOUT, AdsApart } from './AdsApart';
import { CounterContext } from './counting';
import { Library } from './Library';
import { OpinionsContext } from './opinions-context';
import { Reader } from './Reader';
import { useRoute } from './route';
import { restoreFilter } from './shelfFilter';
import { NewVersionNotice, Outdated } from './Updates';

export interface AppProps {
  catalogue: Catalogue;
  /** The books as the server says they are now; without it, those above. */
  shelf?: LiveShelf;
  openStore: () => Promise<SaveStore>;
  newSeed: () => number;
  preferredLanguages: readonly string[];
  /** New versions of the app; without it, none is ever heard of. */
  updates?: Updates;
  /** The invitation to install the app; without it, none is made. */
  install?: Install;
  /** The invitation to donate; without it, none is made. */
  donation?: Donation;
  /** The count of visits; without it, nothing is counted. */
  counter?: Counter;
  /** What readers think of the books; without it, a copy of the app has none. */
  opinions?: Opinions;
  /** This page was loaded by the app in place of another: the reader was already in it. */
  arrived?: boolean;
}

const NO_UPDATES = createUpdates({
  container: undefined,
  reload: () => window.location.reload(),
  // Only for a worker, and there is none.
  stepAside: () => undefined,
  still: () => undefined,
});
const NO_INSTALL: Install = {
  subscribe: () => () => undefined,
  snapshot: () => 'hidden',
  accept: async () => undefined,
  dismiss: () => undefined,
};

const NO_DONATION: Donation = {
  due: () => false,
  shown: () => undefined,
  never: () => undefined,
};

/** The books shown now, and whether another may still come. */
function useBooks(catalogue: Catalogue, shelf: LiveShelf | undefined, bookId: string | null) {
  const subscribe = shelf?.subscribe ?? NO_INSTALL.subscribe;
  const books = useSyncExternalStore(subscribe, () => shelf?.snapshot() ?? catalogue);
  const settled = useSyncExternalStore(subscribe, () => shelf?.settled() ?? true);

  // Before the new screen is seen, so that it does not change once it is.
  useLayoutEffect(() => shelf?.moved(), [shelf, bookId]);
  useEffect(() => {
    if (!shelf) {
      return;
    }
    if (bookId !== null) {
      // A book that is open can be read to the end, whatever becomes of it meanwhile.
      if (settled) {
        shelf.touched();
      }
      return;
    }
    const back = () => {
      if (document.visibilityState === 'visible') {
        shelf.moved();
      }
    };
    const uses = ['pointerdown', 'keydown', 'wheel'] as const;
    uses.forEach((use) => window.addEventListener(use, shelf.touched, { passive: true }));
    document.addEventListener('visibilitychange', back);
    return () => {
      uses.forEach((use) => window.removeEventListener(use, shelf.touched));
      document.removeEventListener('visibilitychange', back);
    };
  }, [shelf, bookId, settled]);
  return { books, settled };
}

const unavailable: SaveStore = {
  read: () => Promise.reject(new Error('No save store')),
  write: () => Promise.reject(new Error('No save store')),
};

export function App({
  catalogue: built,
  shelf,
  openStore,
  newSeed,
  preferredLanguages,
  updates = NO_UPDATES,
  install = NO_INSTALL,
  donation = NO_DONATION,
  counter = NO_COUNTER,
  opinions,
  arrived = false,
}: AppProps) {
  // Before the address is first looked at.
  useState(restoreFilter);
  const route = useRoute();
  const { books: catalogue, settled } = useBooks(built, shelf, route.bookId);
  const offered = useMemo(
    () => [...new Set([...uiLanguages, ...catalogue.books.flatMap((book) => book.languages)])],
    [catalogue],
  );
  const [language, setLanguage] = useState(
    () => readPreference() ?? preferredLanguage(preferredLanguages, offered, FALLBACK_LANGUAGE),
  );
  const [i18n] = useState(() => createI18n(language));
  const [store, setStore] = useState<TrackedStore | null>(null);
  const version = useSyncExternalStore(updates.subscribe, updates.snapshot);
  const unsaved = useSyncExternalStore(
    store?.subscribe ?? NO_INSTALL.subscribe,
    () => store !== null && (store.store === unavailable || store.failing()),
  );
  // Whether the reader has gone from one screen to another since the app was opened.
  // No book is named `#about`: it tells that page from the library.
  // Nor does a book have a `#` in it: that tells its opinions from its page.
  const opinionsOf = route.view === 'opinions' ? `${route.bookId}#opinions` : route.bookId;
  const screen = route.about ? '#about' : opinionsOf;
  const [firstScreen] = useState(screen);
  const [moved, setMoved] = useState(arrived);
  if (!moved && screen !== firstScreen) {
    setMoved(true);
  }

  useEffect(() => {
    let current = true;
    openStore()
      .then(trackWrites)
      .catch((error: unknown) => {
        console.error('Games cannot be saved', error);
        // A newer version of the app has changed the database: this page must not go on as if
        // there were no games.
        if (error instanceof DOMException && error.name === 'VersionError') {
          updates.replaced();
        }
        return { ...trackWrites(unavailable), store: unavailable };
      })
      .then((opened) => current && setStore(opened));
    return () => {
      current = false;
    };
  }, [openStore, updates]);

  useEffect(() => {
    void i18n.changeLanguage(language);
    // The page is in the language of the interface; the texts of a book say their own.
    const shown = matchLanguage(language, uiLanguages) ?? FALLBACK_LANGUAGE;
    document.documentElement.lang = shown;
    document.documentElement.dir = i18n.dir(shown);
  }, [i18n, language]);

  const chooseLanguage = (chosen: string) => {
    writePreference(chosen);
    setLanguage(chosen);
  };

  const [asked, setAsked] = useState(0);
  const reload = () => {
    setAsked((times) => times + 1);
    void updates.apply(store?.settled);
  };

  if (version === 'replaced') {
    return (
      <I18nextProvider i18n={i18n}>
        <Outdated unsaved={unsaved} onReload={reload} />
      </I18nextProvider>
    );
  }

  /** What holds while the same book is open. */
  const home = route.about ? ABOUT : route.bookId;
  const shown = (
    <>
      {route.about && <About arrived={moved} language={language} onLanguage={chooseLanguage} />}
      {store &&
        !route.about &&
        (route.bookId === null ? (
          <Library
            arrived={moved}
            catalogue={catalogue}
            install={install}
            store={store.store}
            language={language}
            languages={offered}
            onLanguage={chooseLanguage}
          />
        ) : (
          <Reader
            key={route.bookId}
            arrived={moved}
            catalogue={catalogue}
            settled={settled}
            bookId={route.bookId}
            view={route.view}
            onReload={reload}
            onUnavailable={() => void updates.check()}
            store={store.store}
            newSeed={newSeed}
            language={language}
            onLanguage={chooseLanguage}
            donation={donation}
          />
        ))}
    </>
  );

  return (
    <I18nextProvider i18n={i18n}>
      <CounterContext value={counter}>
        <OpinionsContext value={opinions ?? null}>
          {__WITH_ADS__ ? (
            <AdsApart
              screen={home}
              settled={store?.settled}
              language={language}
              donation={donation}
            >
              {shown}
            </AdsApart>
          ) : (
            shown
          )}
          {/* After the screen: whenever it appears, nothing above it moves. */}
          <NewVersionNotice
            available={version === 'available'}
            held={version === 'held'}
            asked={asked}
            unsaved={unsaved}
            onReload={reload}
          />
        </OpinionsContext>
      </CounterContext>
    </I18nextProvider>
  );
}
