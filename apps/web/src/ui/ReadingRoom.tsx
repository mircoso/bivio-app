/**
 * A book brought whole: its page and its reading. Loaded, with the engine, only when a book is
 * opened.
 */
import { forChildren } from '../books/audience';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { bookText, type Book } from '../books/catalogue';
import type { Listing } from '../books/listing';
import { NO_COUNTER } from '../counter/deferred';
import { GameController, type Problem } from '../game/controller';
import { discoveriesOf, remembersSomething } from '../game/discoveries';
import type { SaveStore } from '../saves/store';
import type { Donation } from '../support/donation';
import { OpinionsLink } from './BookRating';
import { useCounter } from './counting';
import { DonateInvite } from './Donate';
import { Forget, Found } from './Found';
import { Game } from './Game';
import { Introduction } from './Introduction';
import { AdSlot } from './AdSlot';
import { AdBeside, type AdBesideProps } from './AdUnit';
import { RestartQuestion, type Restart } from './RestartQuestion';
import { bookLink, navigate, readLink, type BookView } from './route';
import { SavesPanel } from './SavesPanel';

export interface ReadingRoomProps {
  book: Book;
  /** Whether the book has been kept to be read offline, once known. */
  kept: Promise<boolean | null>;
  /** The page of the book, or the reading of it. */
  view: BookView;
  store: SaveStore;
  newSeed: () => number;
  language: string;
  /** The title of the book, above what is shown here. */
  heading: RefObject<HTMLHeadingElement | null>;
  /** Reloads the page with the newest version of the app. */
  onReload: () => void;
  donation: Donation;
  /** Not published: only its administrator is reading it. Nothing is asked of a reader, nor counted. */
  waiting: boolean;
  /** The books of the library, for the advert that may follow an ending. */
  shelf?: readonly Listing[];
}

/** What a promise has come to, null before. */
function useSettled(promise: Promise<boolean | null>): boolean | null {
  const [value, setValue] = useState<boolean | null>(null);
  useEffect(() => {
    let current = true;
    void promise.then((settled) => current && setValue(settled));
    return () => {
      current = false;
    };
  }, [promise]);
  return value;
}

function ProblemPanel({
  problem,
  onReload,
  restart,
  onForget,
}: {
  problem: Problem;
  onReload: () => void;
  restart: Restart;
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
      {confirming && <RestartQuestion {...restart} onClose={() => setConfirming(false)} />}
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

/** In a build with no adverts, and for a book that waits, it is what it holds and nothing else. */
function WithAdvert({ waiting, children, ...rest }: AdBesideProps & { waiting: boolean }) {
  return __WITH_ADS__ && !waiting ? <AdBeside {...rest}>{children}</AdBeside> : children;
}

export function ReadingRoom({
  book,
  kept,
  view,
  store,
  newSeed,
  language,
  heading,
  onReload,
  donation,
  waiting,
  shelf = [],
}: ReadingRoomProps) {
  const { t } = useTranslation();
  const everyone = useCounter();
  const counter = waiting ? NO_COUNTER : everyone;
  const keeping = useSettled(kept);
  // The seed source is read when a game starts: a new one must not reopen the book.
  const [seeds] = useState(() => newSeed);
  const controller = useMemo(() => new GameController(book, store, seeds), [book, store, seeds]);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.snapshot);
  /** The reader has done something in this visit, so the focus may follow. */
  const acted = useRef(false);
  const text = bookText(book, language);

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
    if (view !== 'read') {
      // Whoever comes back finds the page after the pause, also where nothing can be kept.
      controller.goOn();
    }
    if (view === 'about') {
      acted.current = false;
      heading.current?.focus();
      if (!controller.snapshot().notSaved) {
        void controller.open();
      }
    }
  }, [view, controller, heading]);

  /** What was to be forgotten for a new game could not be. */
  const [notForgotten, setNotForgotten] = useState(false);
  const failure = useRef<HTMLParagraphElement>(null);
  // The button that was pressed may be far down the page.
  useEffect(() => {
    if (notForgotten) {
      failure.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [notForgotten]);

  const start = () => {
    setNotForgotten(false);
    acted.current = true;
    controller.start();
    navigate(readLink(book.id));
  };

  const startFromNothing = async () => {
    setNotForgotten(false);
    acted.current = true;
    const asked = window.location.hash;
    const result = await controller.restartFromNothing();
    // A reader who has left while it was being written is not brought back.
    if (result === 'done' && window.location.hash === asked) {
      navigate(readLink(book.id));
    }
    // A game moved on elsewhere is said by the panel that takes the page's place.
    setNotForgotten(result === 'failed');
  };
  const restart: Restart = {
    remembered: remembersSomething(book.story.start, snapshot.memory),
    onRestart: start,
    onFromNothing: () => void startFromNothing(),
  };

  /** Goes back into the game in progress, as it is stored now. */
  const resume = async () => {
    const asked = window.location.hash;
    if (!controller.snapshot().notSaved) {
      await controller.open();
    }
    // A reader who has left while it was being read is not brought back.
    if (window.location.hash !== asked) {
      return;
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
  /** In a picture book what undoes a reading is for grown-ups. */
  const inPictures = book.story.layout === 'picture';
  const forget = async () => (await controller.forgetDiscoveries()) === 'done';
  /** The reader has just played their way here, rather than come back to a game that was over. */
  const justEnded = snapshot.step !== null && snapshot.state?.status === 'ended';
  // A game that cannot be read can still be replaced by a save.
  const savesOffered = ready || (snapshot.problem?.kind === 'game' && !snapshot.outdated);

  const invitation = (
    <>
      <OpinionsLink bookId={book.id} />
      {/* Only when the reader has just played their way to an ending, never on the way to it. */}
      {justEnded && <DonateInvite donation={donation} />}
    </>
  );
  const afterEnding = justEnded ? (
    <WithAdvert kind="ending" book={book} waiting={waiting}>
      {invitation}
    </WithAdvert>
  ) : (
    invitation
  );

  return (
    <>
      {snapshot.notSaved && <p className="notice">{t('reader.mayNotSave')}</p>}
      {notForgotten && (
        <p ref={failure} role="alert" className="notice">
          {t('confirm.failed')}
        </p>
      )}
      {snapshot.loading && <p>{t('reader.loading')}</p>}
      {snapshot.outdated && <OutdatedPanel onLoad={() => void controller.open()} />}
      {snapshot.problem && (
        <ProblemPanel
          problem={snapshot.problem}
          onReload={onReload}
          restart={restart}
          onForget={() => void controller.forgetMemory().then(() => heading.current?.focus())}
        />
      )}
      {ready && !reading && (
        <WithAdvert kind="book" book={book} waiting={waiting}>
          <Introduction
            book={book}
            text={text}
            state={snapshot.state}
            onStart={start}
            restart={restart}
            onResume={() => void resume()}
            onSaves={inPictures && snapshot.slots.length > 0 ? openSaves : undefined}
            guarded={inPictures && memory.visited.length > 0 && <Forget onForget={forget} />}
          >
            {!inPictures && snapshot.slots.length > 0 && <p>{savesButton}</p>}
            {waiting ? (
              <p className="aside">{t('reader.waitingOpinions')}</p>
            ) : (
              <OpinionsLink bookId={book.id} forParents={forChildren(book.story.audience)} />
            )}
            {memory.visited.length > 0 && (
              <Found
                discoveries={discoveriesOf(book, memory, text)}
                text={text}
                onForget={inPictures ? undefined : forget}
              />
            )}
            {/* Last, so that nothing moves when it is known. */}
            {keeping !== null && (
              <p className="aside">{t(keeping ? 'book.kept' : 'book.notKept')}</p>
            )}
          </Introduction>
        </WithAdvert>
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
            setNotForgotten(false);
            acted.current = true;
            controller.act(from, action);
            const { state } = controller.snapshot();
            // Reached now, by this action.
            if (state !== from && state?.status === 'ended') {
              counter.ended(book.id);
            }
          }}
          restart={restart}
          onSaves={openSaves}
          onGoOn={() => controller.goOn()}
          onStop={() => navigate(bookLink(book.id))}
          adverts={!waiting}
        />
      )}
      {reading &&
        !waiting &&
        !snapshot.outdated &&
        snapshot.state?.status === 'ended' &&
        !forChildren(book.story.audience) &&
        afterEnding}
      {/* Under the invitation, on the same occasion. */}
      {__WITH_ADS__ && reading && !waiting && !snapshot.outdated && !inPictures && justEnded && (
        <AdSlot
          kind="ending"
          age={book.story.audience?.minAge ?? null}
          finished={book.id}
          books={shelf}
        />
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
