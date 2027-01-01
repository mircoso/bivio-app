import { useEffect, useRef, useState, type ComponentType, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { bookText, type Catalogue, type Listing, type Opened } from '../books/listing';
import { bookPageTitle } from '../books/page-title';
import { NO_COUNTER } from '../counter/deferred';
import { uiLanguages } from '../i18n';
import type { SaveStore } from '../saves/store';
import type { Donation } from '../support/donation';
import { useArrival } from './arrival';
import { useCounter } from './counting';
import { LanguageSelect } from './LanguageSelect';
import type { OpinionsScreenProps } from './OpinionsScreen';
import type { ReadingRoomProps } from './ReadingRoom';
import type { BookView, RouteView } from './route';
import { libraryAddress } from './shelfFilter';
import { useBookWords } from './words';

export interface ReaderProps {
  catalogue: Catalogue;
  /** False while a book not among those may still come. */
  settled: boolean;
  /** The book the address names: there may be none. */
  bookId: string;
  /** The page of the book, the reading of it, or what readers think of it. */
  view: RouteView;
  store: SaveStore;
  newSeed: () => number;
  language: string;
  onLanguage: (language: string) => void;
  arrived: boolean;
  /** Reloads the page with the newest version of the app. */
  onReload: () => void;
  /** A book could not be had: a newer version of the app may be out. */
  onUnavailable: () => void;
  donation: Donation;
}

/**
 * In place of a book that is not among those shown. Who has a game in it is told that the game is
 * still there: the book may have been withdrawn for a while.
 */
function NoBook({ bookId, store }: { bookId: string; store: SaveStore }) {
  const { t } = useTranslation();
  const [started, setStarted] = useState<boolean | null>(null);
  useEffect(() => {
    let current = true;
    store
      .read(bookId)
      .then(({ game }) => game !== null)
      .catch(() => false)
      .then((had) => current && setStarted(had));
    return () => {
      current = false;
    };
  }, [store, bookId]);
  return started === null ? (
    <p>{t('reader.loading')}</p>
  ) : (
    <p className="notice">{t(started ? 'reader.withdrawn' : 'reader.notFound')}</p>
  );
}

export function Reader({
  catalogue,
  settled,
  bookId,
  language,
  onLanguage,
  view,
  ...rest
}: ReaderProps) {
  const { t } = useTranslation();
  // Kept here, so that going to the opinions and back is not coming to the book again.
  const countedRef = useRef(false);
  const listing = catalogue.books.find((book) => book.id === bookId);
  const languages = [...new Set([...uiLanguages, ...(listing?.languages ?? [])])];

  return (
    <div
      className="screen reader"
      data-layout={listing?.story.layout}
      // What readers think of a book is not a page of it.
      data-letters={view === 'opinions' ? undefined : listing?.story.letters}
    >
      <header className="bar">
        <a href={libraryAddress()}>{t('reader.back')}</a>
        <LanguageSelect language={language} languages={languages} onLanguage={onLanguage} />
      </header>
      <main>
        {listing?.waiting && <p className="notice">{t('reader.waitingNotice')}</p>}
        {!listing ? (
          settled ? (
            <NoBook bookId={bookId} store={rest.store} />
          ) : (
            <p>{t('reader.loading')}</p>
          )
        ) : view === 'opinions' && listing.waiting ? (
          <p>{t('reader.waitingOpinions')}</p>
        ) : view === 'opinions' ? (
          // The book itself is not needed, nor brought.
          <OpinionsPage
            book={listing}
            language={language}
            arrived={rest.arrived}
            onReload={rest.onReload}
          />
        ) : (
          <BookScreen
            catalogue={catalogue}
            listing={listing}
            language={language}
            view={view}
            countedRef={countedRef}
            {...rest}
          />
        )}
      </main>
    </div>
  );
}

/** Brought with the first visit to the opinions of a book, then at hand. */
let opinionsScreen: ComponentType<OpinionsScreenProps> | null = null;

function OpinionsPage({ onReload, ...props }: OpinionsScreenProps & { onReload: () => void }) {
  const { t } = useTranslation();
  const [screen, setScreen] = useState(() => ({ Screen: opinionsScreen }));
  const [failed, setFailed] = useState(false);
  const { Screen } = screen;

  useEffect(() => {
    if (Screen) {
      return;
    }
    let current = true;
    import('./OpinionsScreen').then(
      (module) => {
        opinionsScreen = module.OpinionsScreen;
        if (current) {
          setScreen({ Screen: opinionsScreen });
        }
      },
      (error: unknown) => {
        console.warn('The page of the opinions cannot be had now', error);
        if (current) {
          setFailed(true);
        }
      },
    );
    return () => {
      current = false;
    };
  }, [Screen]);

  if (Screen) {
    return <Screen {...props} />;
  }
  return failed ? (
    <div className="panel">
      <p role="alert">{t('opinions.unreachable')}</p>
      {/* Code that failed to arrive stays failed until the page is loaded again. */}
      <button type="button" onClick={onReload}>
        {t('opinions.retry')}
      </button>
    </div>
  ) : (
    <p>{t('reader.loading')}</p>
  );
}

/** Brought with the first book opened, then at hand. */
let room: ComponentType<ReadingRoomProps> | null = null;

interface Ready {
  opened: Opened;
  Room: ComponentType<ReadingRoomProps>;
}

/**
 * A device may say it is back online before what it asks for gets through, and says so only once:
 * after its word, a request that fails is made again after these waits.
 */
const AFTER_RETURN = [1000, 4000];

/**
 * Why a book cannot be read: it cannot be had now, or it is here and written in a way that this
 * version of the app does not know. The engine names that error; it is brought with the first book,
 * so its class is not at hand here.
 */
type Failure = 'unavailable' | 'needsUpdate';
const failureOf = (error: unknown): Failure =>
  error instanceof Error && error.name === 'StoryFormatError' ? 'needsUpdate' : 'unavailable';

/** The book and what shows it; `retry` asks again after a failure. */
function useOpenBook(catalogue: Catalogue, id: string, onUnavailable: () => void) {
  const [ready, setReady] = useState<Ready | null>(() => {
    const opened = catalogue.peek(id);
    return opened && room ? { opened, Room: room } : null;
  });
  const [failed, setFailed] = useState<Failure | null>(null);
  const [attempt, setAttempt] = useState(0);
  /**
   * Whether a request is on its way, whether the network came back while it was, and how many of
   * the tries that follow its return have been made.
   */
  const network = useRef({ asking: false, returned: false, tries: AFTER_RETURN.length });
  // Only what is current when it fails is told of it.
  const unavailable = useRef(onUnavailable);
  useEffect(() => {
    unavailable.current = onUnavailable;
  });
  const done = ready !== null;

  useEffect(() => {
    if (done) {
      return;
    }
    let current = true;
    let again: number | undefined;
    const heard = network.current;
    heard.asking = true;
    heard.returned = false;
    // Code that failed to arrive stays failed until the page is loaded again.
    // With it, what reads a book, which the catalogue asks for too.
    const code = Promise.all([import('./ReadingRoom'), import('../books/package')]).then(
      ([module]) => (room = module.ReadingRoom),
      (error: unknown) => {
        const reload = () => window.location.reload();
        if (heard.returned) {
          reload();
        } else {
          window.addEventListener('online', reload, { once: true });
        }
        throw error;
      },
    );
    Promise.all([catalogue.open(id), code]).then(
      ([opened, Room]) => {
        if (current) {
          heard.asking = false;
          setReady({ opened, Room });
          setFailed(null);
        }
      },
      (error: unknown) => {
        console.warn(`"${id}" cannot be had now`, error);
        if (!current) {
          return;
        }
        heard.asking = false;
        const failure = failureOf(error);
        if (failure === 'needsUpdate') {
          setFailed(failure);
          unavailable.current();
          return;
        }
        // What failed may have been asked for without the network there is now.
        if (heard.returned) {
          setAttempt((count) => count + 1);
          return;
        }
        setFailed(failure);
        unavailable.current();
        const wait = AFTER_RETURN[heard.tries];
        if (wait !== undefined) {
          heard.tries += 1;
          again = window.setTimeout(() => setAttempt((count) => count + 1), wait);
        }
      },
    );
    return () => {
      current = false;
      window.clearTimeout(again);
    };
  }, [catalogue, id, done, attempt]);

  const retry = () => setAttempt((count) => count + 1);
  // The network coming back is as good as asking. It is listened for all along: asking again while
  // a request is on its way would only be given that request.
  useEffect(() => {
    if (done) {
      return;
    }
    const back = () => {
      network.current.tries = 0;
      if (network.current.asking) {
        network.current.returned = true;
      } else {
        retry();
      }
    };
    window.addEventListener('online', back);
    return () => window.removeEventListener('online', back);
  }, [done]);

  return { ready, failed, retry };
}

interface BookScreenProps extends Omit<ReaderProps, 'bookId' | 'onLanguage' | 'view' | 'settled'> {
  listing: Listing;
  view: BookView;
  /** Whether this coming to the book has been counted. */
  countedRef: RefObject<boolean>;
}

function BookScreen({
  catalogue,
  listing,
  language,
  arrived,
  onReload,
  onUnavailable,
  countedRef,
  ...rest
}: BookScreenProps) {
  const { t } = useTranslation();
  const heading = useArrival(arrived);
  const text = bookText(listing, language);
  const { marks } = useBookWords(text);
  const title = text(listing.story.titleKey);
  const { ready, failed, retry } = useOpenBook(catalogue, listing.id, onUnavailable);
  /** The reader has pressed the button that goes once the book is there. */
  const asked = useRef(false);

  // The page of a book says what it is, as search engines read it (`build/seo.ts`); while the
  // book is read, its name is enough.
  const about = rest.view === 'about';
  useEffect(() => {
    document.title = about ? bookPageTitle(title, text.language) : title;
  }, [about, title, text.language]);

  // Once for each time the reader comes to the book, when it is there to be read.
  const everyone = useCounter();
  // Whoever reads a book that waits is not one of its readers.
  const counter = listing.waiting ? NO_COUNTER : everyone;
  useEffect(() => {
    if (ready && !countedRef.current) {
      countedRef.current = true;
      counter.opened(listing.id);
    }
  }, [ready, counter, listing.id, countedRef]);

  useEffect(() => {
    if (ready && asked.current) {
      asked.current = false;
      heading.current?.focus();
    }
  }, [ready, heading]);

  return (
    <>
      <h1 ref={heading} tabIndex={-1} {...marks}>
        {title}
      </h1>
      {ready ? (
        <ready.Room
          book={ready.opened.book}
          kept={ready.opened.kept}
          language={language}
          heading={heading}
          onReload={onReload}
          waiting={listing.waiting ?? false}
          {...(__WITH_ADS__ ? { shelf: catalogue.books } : null)}
          {...rest}
        />
      ) : failed === 'needsUpdate' ? (
        <div className="panel">
          <p role="alert">{t('book.needsUpdate')}</p>
          <button type="button" onClick={onReload}>
            {t('update.reload')}
          </button>
        </div>
      ) : failed ? (
        <div className="panel">
          <p role="alert">{t('book.unavailable')}</p>
          <button
            type="button"
            onClick={() => {
              asked.current = true;
              retry();
            }}
          >
            {t('book.retry')}
          </button>
        </div>
      ) : (
        <p>{t('reader.loading')}</p>
      )}
    </>
  );
}
