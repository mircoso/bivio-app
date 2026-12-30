import { useEffect, useRef, useState, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { bookText, type Catalogue, type Listing, type Opened } from '../books/listing';
import { uiLanguages } from '../i18n';
import type { SaveStore } from '../saves/store';
import type { Donation } from '../support/donation';
import { useArrival } from './arrival';
import { LanguageSelect } from './LanguageSelect';
import type { ReadingRoomProps } from './ReadingRoom';
import { libraryLink, type BookView } from './route';
import { useBookWords } from './words';

export interface ReaderProps {
  catalogue: Catalogue;
  /** The book the address names: there may be none. */
  bookId: string;
  /** The page of the book, or the reading of it. */
  view: BookView;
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

export function Reader({ catalogue, bookId, language, onLanguage, ...rest }: ReaderProps) {
  const { t } = useTranslation();
  const listing = catalogue.books.find((book) => book.id === bookId);
  const languages = [...new Set([...uiLanguages, ...(listing?.languages ?? [])])];

  return (
    <div className="screen reader">
      <header className="bar">
        <a href={libraryLink}>{t('reader.back')}</a>
        <LanguageSelect language={language} languages={languages} onLanguage={onLanguage} />
      </header>
      <main>
        {listing ? (
          <BookScreen catalogue={catalogue} listing={listing} language={language} {...rest} />
        ) : (
          <p className="notice">{t('reader.notFound')}</p>
        )}
      </main>
    </div>
  );
}

/** Brought with the first book opened, then at hand. */
let room: ComponentType<ReadingRoomProps> | null = null;

interface Ready {
  opened: Opened;
  Room: ComponentType<ReadingRoomProps>;
}

/** The book and what shows it; `retry` asks again after a failure. */
function useOpenBook(catalogue: Catalogue, id: string, onUnavailable: () => void) {
  const [ready, setReady] = useState<Ready | null>(() => {
    const opened = catalogue.peek(id);
    return opened && room ? { opened, Room: room } : null;
  });
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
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
    // Code that failed to arrive stays failed until the page is loaded again.
    // With it, what reads a book, which the catalogue asks for too.
    const code = Promise.all([import('./ReadingRoom'), import('../books/package')]).then(
      ([module]) => (room = module.ReadingRoom),
      (error: unknown) => {
        window.addEventListener('online', () => window.location.reload(), { once: true });
        throw error;
      },
    );
    Promise.all([catalogue.open(id), code]).then(
      ([opened, Room]) => {
        if (current) {
          setReady({ opened, Room });
          setFailed(false);
        }
      },
      (error: unknown) => {
        console.warn(`"${id}" cannot be had now`, error);
        if (current) {
          setFailed(true);
          unavailable.current();
        }
      },
    );
    return () => {
      current = false;
    };
  }, [catalogue, id, done, attempt]);

  const retry = () => setAttempt((count) => count + 1);
  // The network coming back is as good as asking.
  useEffect(() => {
    if (!failed || done) {
      return;
    }
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [failed, done]);

  return { ready, failed, retry };
}

interface BookScreenProps extends Omit<ReaderProps, 'bookId' | 'onLanguage'> {
  listing: Listing;
}

function BookScreen({
  catalogue,
  listing,
  language,
  arrived,
  onUnavailable,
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

  useEffect(() => {
    document.title = title;
  }, [title]);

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
          {...rest}
        />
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
