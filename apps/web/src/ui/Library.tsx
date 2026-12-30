import { loadSave } from '@bivio/engine';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { bookText, type Book, type Catalogue } from '../books/catalogue';
import { skippedUiFiles } from '../i18n';
import type { SaveStore } from '../saves/store';
import type { Install } from '../pwa/install';
import { useArrival } from './arrival';
import { InstallHint } from './InstallHint';
import { LanguageSelect, type LanguageProps } from './LanguageSelect';
import { Picture } from './Picture';
import { aboutLink, bookLink } from './route';
import { DonateLink } from './Donate';
import { useWrittenIn } from './written';

export interface LibraryProps extends LanguageProps {
  arrived: boolean;
  catalogue: Catalogue;
  store: SaveStore;
  install: Install;
}

/** A game that cannot be read counts too: there is something to go back to. */
function inProgress({ story }: Book, game: string): boolean {
  try {
    return loadSave(story, game).status !== 'ended';
  } catch {
    return true;
  }
}

/** The books with a game in progress. */
function useStarted({ catalogue, store }: LibraryProps): ReadonlySet<string> {
  const [started, setStarted] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    let current = true;
    Promise.all(
      catalogue.books.map(async (book) => {
        const { game } = await store.read(book.id);
        return game !== null && inProgress(book, game) ? book.id : null;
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
function Entry({ book, language, started }: { book: Book; language: string; started: boolean }) {
  const { t, i18n } = useTranslation();
  const writtenIn = useWrittenIn(book);
  const text = bookText(book, language);
  const marks = { lang: text.language, dir: i18n.dir(text.language) };
  const { titleKey, descriptionKey, cover } = book.story;
  const titleId = `book-${book.id}`;
  return (
    <li>
      <Picture book={book} picture={cover} kind="cover" text={text} />
      <div>
        <h2 id={titleId} {...marks}>
          {text(titleKey)}
        </h2>
        {descriptionKey !== undefined && <p {...marks}>{text(descriptionKey)}</p>}
        <p className="aside">{writtenIn}</p>
        <a className="button" href={bookLink(book.id)} aria-describedby={titleId}>
          {t(started ? 'library.continue' : 'library.read')}
        </a>
      </div>
    </li>
  );
}

export function Library(props: LibraryProps) {
  const { catalogue, language, languages, onLanguage } = props;
  const { t } = useTranslation();
  const started = useStarted(props);
  const title = useArrival(props.arrived);

  useEffect(() => {
    document.title = t('app.name');
  });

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
        <ul className="fork books">
          {catalogue.books.map((book) => (
            <Entry key={book.id} book={book} language={language} started={started.has(book.id)} />
          ))}
        </ul>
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
