import { isLanguageTag } from '@bivio/engine';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { I18nextProvider } from 'react-i18next';
import type { Catalogue } from '../books/listing';
import { NO_COUNTER, type Counter } from '../counter/deferred';
import { createI18n, FALLBACK_LANGUAGE, uiLanguages } from '../i18n';
import { matchLanguage, preferredLanguage } from '../i18n/match';
import type { Opinions } from '../opinions/client';
import { browserKeyValueStore } from '../platform/storage';
import type { Install } from '../pwa/install';
import { createUpdates, type Updates } from '../pwa/updates';
import type { SaveStore } from '../saves/store';
import type { Donation } from '../support/donation';
import { trackWrites, type TrackedStore } from '../saves/track';
import { About } from './About';
import { CounterContext } from './counting';
import { Library } from './Library';
import { OpinionsContext } from './opinions-context';
import { Reader } from './Reader';
import { useRoute } from './route';
import { restoreFilter } from './shelfFilter';
import { NewVersionNotice, Outdated } from './Updates';

export interface AppProps {
  catalogue: Catalogue;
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

const PREFERENCE = 'bivio.language';

/** Where the browser keeps nothing, the choice lasts as long as the page. */
function readPreference(): string | null {
  try {
    const storage = browserKeyValueStore();
    const saved = storage?.getItem(PREFERENCE) ?? null;
    if (saved !== null && !isLanguageTag(saved)) {
      console.warn(`The saved language "${saved}" is not one: it is forgotten`);
      storage?.removeItem(PREFERENCE);
      return null;
    }
    return saved;
  } catch {
    return null;
  }
}

function writePreference(language: string): void {
  try {
    browserKeyValueStore()?.setItem(PREFERENCE, language);
  } catch {
    // Nothing to do: the language is still the chosen one for this visit.
  }
}

const unavailable: SaveStore = {
  read: () => Promise.reject(new Error('No save store')),
  write: () => Promise.reject(new Error('No save store')),
};

export function App({
  catalogue,
  openStore,
  newSeed,
  preferredLanguages,
  updates = NO_UPDATES,
  install = NO_INSTALL,
  donation = NO_DONATION,
  counter = NO_COUNTER,
  opinions,
}: AppProps) {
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
  // Before the address is first looked at.
  useState(restoreFilter);
  const route = useRoute();
  // Whether the reader has gone from one screen to another since the app was opened.
  // No book is named `#about`: it tells that page from the library.
  // Nor does a book have a `#` in it: that tells its opinions from its page.
  const opinionsOf = route.view === 'opinions' ? `${route.bookId}#opinions` : route.bookId;
  const screen = route.about ? '#about' : opinionsOf;
  const [firstScreen] = useState(screen);
  const [moved, setMoved] = useState(false);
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

  return (
    <I18nextProvider i18n={i18n}>
      <CounterContext value={counter}>
        <OpinionsContext value={opinions ?? null}>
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
