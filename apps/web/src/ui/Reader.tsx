import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { bookText, type Book } from '../books/catalogue';
import { uiLanguages } from '../i18n';
import { GameController, type Problem } from '../game/controller';
import { discoveriesOf } from '../game/discoveries';
import type { SaveStore } from '../saves/store';
import { Confirm } from './Confirm';
import { Found } from './Found';
import { SavesPanel } from './SavesPanel';
import { LanguageSelect } from './LanguageSelect';
import { useArrival } from './arrival';
import { libraryLink, navigate, readLink, type BookView } from './route';
import { useBookWords } from './words';
import type { Donation } from '../support/donation';
import { DonateInvite } from './Donate';
import { Game } from './Game';
import { Introduction } from './Introduction';

export interface ReaderProps {
  /** Undefined when the address names no book. */
  book: Book | undefined;
  /** The page of the book, or the reading of it. */
  view: BookView;
  store: SaveStore;
  newSeed: () => number;
  language: string;
  onLanguage: (language: string) => void;
  arrived: boolean;
  /** Reloads the page with the newest version of the app. */
  onReload: () => void;
  donation: Donation;
}

export function Reader({ book, language, onLanguage, ...rest }: ReaderProps) {
  const { t } = useTranslation();
  const languages = [...new Set([...uiLanguages, ...(book?.languages ?? [])])];

  return (
    <div className="screen reader">
      <header className="bar">
        <a href={libraryLink}>{t('reader.back')}</a>
        <LanguageSelect language={language} languages={languages} onLanguage={onLanguage} />
      </header>
      <main>
        {book ? (
          <OpenBook book={book} language={language} {...rest} />
        ) : (
          <p className="notice">{t('reader.notFound')}</p>
        )}
      </main>
    </div>
  );
}

function ProblemPanel({
  problem,
  onReload,
  onStartOver,
  onForget,
}: {
  problem: Problem;
  onReload: () => void;
  onStartOver: () => void;
  onForget: () => void;
}) {
  const { t } = useTranslation();
  // The game that cannot be read is still a game: replacing it asks first.
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="panel">
      <p role="alert">{t(`problem.${problem.kind}.${problem.code}`)}</p>
      {/* What a newer version wrote is read by having that version, not by giving it up. */}
      {problem.code === 'newer-save-version' && (
        <button type="button" onClick={onReload}>
          {t('update.reload')}
        </button>
      )}
      {problem.kind === 'game' ? (
        <button type="button" onClick={() => setConfirming(true)}>
          {t('problem.startOver')}
        </button>
      ) : (
        <button type="button" onClick={onForget}>
          {t('problem.forget')}
        </button>
      )}
      {confirming && (
        <Confirm
          onKeep={() => setConfirming(false)}
          onYes={() => {
            setConfirming(false);
            onStartOver();
          }}
        />
      )}
    </div>
  );
}

/** Shown in place of a page that is no longer the latest one. */
function OutdatedPanel({ onLoad }: { onLoad: () => void }) {
  const { t } = useTranslation();
  const load = useRef<HTMLButtonElement>(null);
  // The control the reader used is gone with the page.
  useEffect(() => load.current?.focus(), []);
  return (
    <div className="panel">
      <p role="alert">{t('outdated.message')}</p>
      <button type="button" ref={load} onClick={onLoad}>
        {t('outdated.load')}
      </button>
    </div>
  );
}

interface OpenBookProps {
  book: Book;
  view: BookView;
  store: SaveStore;
  newSeed: () => number;
  language: string;
  arrived: boolean;
  onReload: () => void;
  donation: Donation;
}

function OpenBook({
  book,
  view,
  store,
  newSeed,
  language,
  arrived,
  onReload,
  donation,
}: OpenBookProps) {
  const { t } = useTranslation();
  // The seed source is read when a game starts: a new one must not reopen the book.
  const [seeds] = useState(() => newSeed);
  const controller = useMemo(() => new GameController(book, store, seeds), [book, store, seeds]);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.snapshot);
  /** The reader has done something in this visit, so the focus may follow. */
  const acted = useRef(false);
  const heading = useArrival(arrived);
  const text = bookText(book, language);
  const { marks } = useBookWords(text);
  const title = text(book.story.titleKey);

  useEffect(() => {
    void controller.open();
  }, [controller]);

  // Coming back to the page of the book: another window may have moved the game on. A game that
  // cannot be saved is only here, and reading again would lose it.
  const shown = useRef(view);
  useEffect(() => {
    if (shown.current === view) {
      return;
    }
    shown.current = view;
    if (view === 'about') {
      acted.current = false;
      heading.current?.focus();
      if (!controller.snapshot().notSaved) {
        void controller.open();
      }
    }
  }, [view, controller, heading]);

  useEffect(() => {
    document.title = title;
  }, [title]);

  const start = () => {
    acted.current = true;
    controller.start();
    navigate(readLink(book.id));
  };

  /** Goes back into the game in progress, as it is stored now. */
  const resume = async () => {
    if (!controller.snapshot().notSaved) {
      await controller.open();
    }
    acted.current = true;
    navigate(readLink(book.id));
  };

  const ready = !snapshot.loading && !snapshot.problem && !snapshot.outdated;
  const reading = view === 'read' && snapshot.state !== null;

  /** The view the saves were opened on: going to another closes them. */
  const [savesView, setSavesView] = useState<BookView | null>(null);
  if (savesView !== null && savesView !== view) {
    setSavesView(null);
  }
  /** Counts the saves loaded, so that the focus goes to the page each one opens. */
  const [loads, setLoads] = useState(0);
  useEffect(() => {
    if (loads > 0) {
      window.scrollTo(0, 0);
      document.querySelector<HTMLElement>('.page')?.focus({ preventScroll: true });
    }
  }, [loads]);
  const openSaves = () => {
    // Another window may have made or removed some.
    void controller.refreshSlots();
    setSavesView(view);
  };
  const savesButton = (
    <button type="button" className="quiet" onClick={openSaves}>
      {t('saves.open')}
    </button>
  );
  const { memory } = snapshot;
  // A game that cannot be read can still be replaced by a save.
  const savesOffered = ready || (snapshot.problem?.kind === 'game' && !snapshot.outdated);

  return (
    <>
      <h1 ref={heading} tabIndex={-1} {...marks}>
        {title}
      </h1>
      {snapshot.notSaved && <p className="notice">{t('reader.mayNotSave')}</p>}
      {snapshot.loading && <p>{t('reader.loading')}</p>}
      {snapshot.outdated && <OutdatedPanel onLoad={() => void controller.open()} />}
      {snapshot.problem && (
        <ProblemPanel
          problem={snapshot.problem}
          onReload={onReload}
          onStartOver={start}
          onForget={() => void controller.forgetMemory().then(() => heading.current?.focus())}
        />
      )}
      {ready && !reading && (
        <Introduction
          book={book}
          text={text}
          state={snapshot.state}
          onStart={start}
          onResume={() => void resume()}
        >
          {snapshot.slots.length > 0 && <p>{savesButton}</p>}
          {memory.visited.length > 0 && (
            <Found
              discoveries={discoveriesOf(book, memory, text)}
              text={text}
              onForget={async () => (await controller.forgetDiscoveries()) === 'done'}
            />
          )}
        </Introduction>
      )}
      {snapshot.problem?.kind === 'game' && snapshot.slots.length > 0 && <p>{savesButton}</p>}
      {reading && snapshot.state && !snapshot.outdated && (
        <Game
          book={book}
          text={text}
          snapshot={snapshot}
          state={snapshot.state}
          acted={acted}
          onAction={(from, action) => {
            acted.current = true;
            controller.act(from, action);
          }}
          onRestart={start}
          onSaves={openSaves}
        />
      )}
      {/* Only when the reader has just played their way to an ending, never on the way to it. */}
      {reading && !snapshot.outdated && snapshot.step && snapshot.state?.status === 'ended' && (
        <DonateInvite donation={donation} />
      )}
      {savesView === view && savesOffered && (
        <SavesPanel
          book={book}
          text={text}
          snapshot={snapshot}
          controller={controller}
          onClose={() => setSavesView(null)}
          onLoaded={() => {
            acted.current = true;
            setSavesView(null);
            navigate(readLink(book.id));
            setLoads((count) => count + 1);
          }}
        />
      )}
    </>
  );
}
