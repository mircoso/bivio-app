import { isEndedSave } from '@bivio/engine';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { filterAddress, filtersOffered, matching, NO_FILTER, offered } from '../books/filters';
import { readFilter, type Filter } from '../books/filters';
import { onPage, pageCount, readPage, shelfAddress, validPage } from '../books/paging';
import { sorted, type Sort } from '../books/sorting';
import { bookText, type Catalogue, type Listing } from '../books/listing';
import { skippedUiFiles } from '../i18n';
import type { SaveStore } from '../saves/store';
import type { Install } from '../pwa/install';
import { libraryAge } from '../support/adRules';
import { AdSlot } from './AdSlot';
import { useArrival } from './arrival';
import { BookFacts } from './BookFacts';
import { BookRating } from './BookRating';
import { Filters } from './Filters';
import { InstallHint } from './InstallHint';
import { LanguageSelect, type LanguageProps } from './LanguageSelect';
import { Picture } from './Picture';
import { aboutLink, bookLink, navigate } from './route';
import { rememberShelf } from './shelfFilter';
import { readSort, rememberSort } from './shelfSort';
import { Pager } from './Pager';
import { SortSelect } from './SortSelect';
import { DonateLink } from './Donate';
import { useWrittenIn } from './written';

export interface LibraryProps extends LanguageProps {
  arrived: boolean;
  catalogue: Catalogue;
  store: SaveStore;
  install: Install;
}

/** The books with a game in progress. */
function useStarted({ catalogue, store }: LibraryProps): ReadonlySet<string> {
  const [started, setStarted] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    let current = true;
    Promise.all(
      catalogue.books.map(async (book) => {
        const { game } = await store.read(book.id);
        // A game that cannot be read counts too: there is something to go back to.
        return game !== null && !isEndedSave(game) ? book.id : null;
      }),
    )
      .then((ids) => current && setStarted(new Set(ids.filter((id) => id !== null))))
      // The book says what is wrong once it is opened.
      .catch((error: unknown) => console.error('The saved games cannot be read', error));
    return () => {
      current = false;
    };
  }, [catalogue, store]);
  return started;
}

/** One book among those to choose from. */
function Entry({ book, language, started }: { book: Listing; language: string; started: boolean }) {
  const { t, i18n } = useTranslation();
  const writtenIn = useWrittenIn(book);
  const text = bookText(book, language);
  const marks = { lang: text.language, dir: i18n.dir(text.language) };
  const { titleKey, descriptionKey, cover } = book.story;
  const titleId = `book-${book.id}`;
  return (
    <li data-letters={book.story.letters}>
      <Picture book={book} picture={cover} kind="cover" text={text} />
      <div>
        <h2 id={titleId} {...marks}>
          {text(titleKey)}
        </h2>
        {book.waiting && <p className="waiting">{t('reader.waiting')}</p>}
        {descriptionKey !== undefined && <p {...marks}>{text(descriptionKey)}</p>}
        <BookFacts about={book.story} />
        <p className="aside">{writtenIn}</p>
        {!book.waiting && <BookRating bookId={book.id} />}
        <a className="button" href={bookLink(book.id)} aria-describedby={titleId}>
          {t(started ? 'library.continue' : 'library.read')}
        </a>
      </div>
    </li>
  );
}

const subscribe = (changed: () => void) => {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
};

/**
 * What the address says of the books shown, the filter and the page, and the ways to change them
 * and the order. The page asked for is brought among those there are.
 */
function useShelf(books: readonly Listing[]) {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const filter = offered(books, readFilter(hash));
  const kept = matching(books, filter);
  const page = validPage(readPage(hash), kept.length);
  // Read before the first frame, so that the list never changes under the eyes of the reader.
  const [sort, setSort] = useState(readSort);
  useEffect(() => {
    const address = window.location.hash;
    // Since this drawing the reader may have turned a page: what was drawn says nothing of the new
    // address, which is looked at once it has been drawn too.
    if (address !== hash) {
      return;
    }
    // On the way elsewhere the address is no longer the library's: it says nothing of the shelf.
    if (!/^(#\/(\?.*)?)?$/.test(address)) {
      return;
    }
    rememberShelf(filter, page);
    const asked = new URLSearchParams(address.slice(address.indexOf('?') + 1)).get('page');
    if (asked !== null && asked !== (page > 1 ? String(page) : null)) {
      navigate(shelfAddress(filter, page), true);
    }
  });
  const changeFilter = (next: Filter, again = false) => navigate(filterAddress(next), again);
  const changeSort = (next: Sort) => {
    rememberSort(next);
    setSort(next);
    // Another order starts from its first page. The page left stays behind, to go back to.
    if (page > 1) {
      navigate(filterAddress(filter));
    }
  };
  return { filter, kept, page, sort, changeFilter, changeSort };
}

/**
 * The top of the list takes the focus, and is scrolled to, when the reader turns the page. A new
 * filter or order leaves both where they are, on the control being used.
 */
function useTurnedPage(shelf: string, page: number) {
  const list = useRef<HTMLUListElement>(null);
  const before = useRef({ shelf, page });
  useEffect(() => {
    const was = before.current;
    before.current = { shelf, page };
    if (was.shelf === shelf && was.page !== page) {
      list.current?.scrollIntoView({ block: 'start' });
      list.current?.focus({ preventScroll: true });
    }
  }, [shelf, page]);
  return list;
}

export function Library(props: LibraryProps) {
  const { catalogue, language, languages, onLanguage } = props;
  const { t } = useTranslation();
  const started = useStarted(props);
  const title = useArrival(props.arrived);
  const shelf = useShelf(catalogue.books);
  const { filter, page, sort, changeFilter: setFilter } = shelf;
  const { genres, ages } = filtersOffered(catalogue.books);
  const books = sorted(shelf.kept, sort, language);
  const pages = pageCount(books.length);
  const list = useTurnedPage(`${filter.genre} ${filter.age} ${sort}`, page);
  const firstFilter = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    // The page may already say more after the name (`build/seo.ts`): search engines read it here.
    const name = t('app.name');
    if (!document.title.startsWith(name)) {
      document.title = name;
    }
  });

  const entries = onPage(books, page).map((book) => (
    <Entry key={book.id} book={book} language={language} started={started.has(book.id)} />
  ));
  // After the first book of the page, never before it. No book is named with an `@`.
  if (__WITH_ADS__ && entries.length > 0) {
    entries.splice(
      1,
      0,
      <AdSlot
        // Another shelf, another place: what the network was is looked at again.
        key={`@ad ${filter.genre} ${filter.age} ${page}`}
        kind="library"
        age={libraryAge(books, filter.age)}
        books={catalogue.books}
      />,
    );
  }

  return (
    <div className="screen library">
      <header className="bar">
        <p className="brand">{t('app.name')}</p>
        <LanguageSelect language={language} languages={languages} onLanguage={onLanguage} />
      </header>
      <main>
        <h1 ref={title} tabIndex={-1}>
          {t('library.title')}
        </h1>
        <p className="tagline">{t('app.tagline')}</p>
        {catalogue.books.length === 0 && <p>{t('library.empty')}</p>}
        <Filters
          filter={filter}
          genres={genres}
          ages={ages}
          shown={books.length}
          onFilter={setFilter}
          first={firstFilter}
        >
          {catalogue.books.length > 1 && <SortSelect sort={sort} onSort={shelf.changeSort} />}
        </Filters>
        {books.length === 0 && catalogue.books.length > 0 && (
          <div className="panel">
            <p>{t('filter.none')}</p>
            <button
              type="button"
              onClick={() => {
                setFilter(NO_FILTER);
                firstFilter.current?.focus();
              }}
            >
              {t('filter.reset')}
            </button>
          </div>
        )}
        <ul ref={list} className="fork books" aria-label={t('library.list')} tabIndex={-1}>
          {entries}
        </ul>
        {pages > 1 && <Pager filter={filter} page={page} pages={pages} />}
        {[...skippedUiFiles, ...catalogue.skipped].map((file) => (
          <p key={file} className="notice">
            {t('library.skipped', { file })}
          </p>
        ))}
        {catalogue.broken.map((folder) => (
          <p key={folder} className="notice">
            {t('library.broken', { folder })}
          </p>
        ))}
        <InstallHint install={props.install} />
      </main>
      <footer className="colophon">
        <a href={aboutLink}>{t('about.link')}</a>
        <DonateLink />
      </footer>
    </div>
  );
}
