/**
 * The page where the author reads what waits, publishes or refuses it, and takes down what is
 * published; and where the books are published and withdrawn. What readers wrote is shown as text, never as markup nor as a link, and what in it
 * cannot be seen is shown as its code.
 *
 * No answer of the server moves anything, so that a press meant for one entry cannot reach another.
 * What has been dealt with stays in its place, with what became of it, until the lists are asked for
 * again; all that an answer may say or change has its room from the start; and the page has either
 * the lists or something to say in their place, never both.
 */
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { listingOf } from '../books/library';
import { bookText } from '../books/listing';
import type { ManagedBook } from '../books/shared';
import { languageName, uiLanguages, FALLBACK_LANGUAGE } from '../i18n';
import { matchLanguage } from '../i18n/match';
import { visible, type Asked, type Judged, type ModerationList } from '../opinions/moderation';
import type { Lists, ModerationService, Problem } from './client';
import { watchMoves, type Moves } from './moves';
import { createModerationI18n } from './texts';

/** The title of a book and the language it is in; null for a book this version does not have. */
export type TitleOf = (book: string) => { title: string; language: string } | null;

export interface ModerationProps {
  service: ModerationService;
  titleOf: TitleOf;
  language: string;
  /** Told that there is a session, or none; and again when what it sees of the books has changed. */
  onSession?: (open: boolean) => void;
}

/** What a button does, as its words are called. */
type OpinionButton = 'approve' | 'reject' | 'remove' | 'spoiler' | 'unmark';
/** `retire` withdraws a book that is part of the app, whose files stay for a while. */
type BookButton = 'publish' | 'withdraw' | 'retire';
type Button = OpinionButton | BookButton;

const ASKED: Record<OpinionButton, Asked> = {
  approve: { action: 'approve' },
  reject: { action: 'reject' },
  remove: { action: 'remove' },
  spoiler: { action: 'spoiler' },
  unmark: { action: 'spoiler', off: true },
};

/** What is done only after a question: it cannot be taken back, or everyone sees it at once. */
type Grave = 'reject' | 'remove' | BookButton;
const GRAVE: readonly Button[] = ['reject', 'remove', 'publish', 'withdraw', 'retire'];
const isGrave = <Of extends Button>(button: Of): button is Of & Grave => GRAVE.includes(button);

/** An entry: a contribution by its number, a book by its name. */
type Key = number | string;

/** What became of an entry, said in its place. */
interface Outcome {
  text: string;
  /** What was asked was not done. */
  wrong: boolean;
  /** There is nothing left to decide. */
  over: boolean;
  /** It is the entry that was pressed, not one that went with it. */
  own: boolean;
}

const NO_OUTCOMES: ReadonlyMap<Key, Outcome> = new Map();

function SignIn({ service, onOpen }: { service: ModerationService; onOpen: () => void }) {
  const { t } = useTranslation();
  const [checking, setChecking] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const codeField = useRef<HTMLInputElement>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const [key, code] = ['key', 'code'].map((name) => String(form.get(name) ?? ''));
    setChecking(true);
    setProblem(null);
    const why = await service.signIn(key as string, code as string);
    setChecking(false);
    if (why === null) {
      onOpen();
      return;
    }
    setProblem(why);
    // It is good once and not for long: whatever went wrong, the next try has another.
    if (codeField.current) {
      codeField.current.value = '';
      codeField.current.focus();
    }
  };

  // Both at once: a step for each would tell whoever tries that the key was right.
  return (
    <form className="panel sign-in" onSubmit={(event) => void submit(event)}>
      <label>
        {t('moderation.key')}
        <input
          type="password"
          name="key"
          required
          autoComplete="current-password"
          autoCapitalize="none"
          spellCheck={false}
        />
      </label>
      <label>
        {t('moderation.code')}
        <input
          ref={codeField}
          type="text"
          name="code"
          required
          inputMode="numeric"
          autoComplete="one-time-code"
          autoCapitalize="none"
          spellCheck={false}
        />
      </label>
      {problem && <p role="alert">{t(`moderation.problem.${problem}`)}</p>}
      <button type="submit" disabled={checking}>
        {t(checking ? 'moderation.entering' : 'moderation.enter')}
      </button>
    </form>
  );
}

/** What is not for now keeps its room: it cannot be seen, pressed, reached or read aloud. */
const only = (now: boolean) => (now ? undefined : ({ visibility: 'hidden' } as const));

/** All that may be said in an entry: the longest, as wide as the page is, says how much room it takes. */
const SAID = [
  'moderation.spoiler',
  'moderation.done.approve',
  'moderation.done.reject',
  'moderation.done.remove',
  'moderation.done.spoiler',
  'moderation.done.unmark',
  'moderation.problem.unchanged',
  'moderation.problem.failed',
] as const;
const SAID_OF_BOOKS = [
  'moderation.done.publish',
  'moderation.done.withdraw',
  'moderation.done.retire',
  'moderation.problem.unchanged',
  'moderation.problem.failed',
] as const;

function Question({
  button,
  now,
  onKeep,
  onYes,
}: {
  button: Grave;
  now: boolean;
  onKeep: () => void;
  onYes: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const safe = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (now) {
      // Taking the focus would bring the button to the middle of the window.
      safe.current?.focus({ preventScroll: true });
      box.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [now]);
  return (
    <div
      ref={box}
      role="group"
      aria-labelledby={id}
      style={only(now)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          onKeep();
        }
      }}
    >
      <p id={id} className="question-title">
        {t(`moderation.ask.${button}.title`)}
      </p>
      <p>{t(`moderation.ask.${button}.body`)}</p>
      <div className="row">
        <button type="button" ref={safe} onClick={onKeep}>
          {t('moderation.cancel')}
        </button>
        <button type="button" className="quiet" onClick={onYes}>
          {t(`moderation.action.${button}`)}
        </button>
      </div>
    </div>
  );
}

/**
 * What can be done with an entry, the question before what is grave, and what became of it. They are
 * one over the other, each always there once it has been, so that the browser gives them all the room
 * of the largest, at any width.
 */
function Decision<Of extends Button>({
  name,
  spoiler = false,
  buttons,
  sayings,
  outcome,
  onAct,
}: {
  name: string;
  spoiler?: boolean;
  buttons: readonly Of[];
  /** All that may be said of it. */
  sayings: typeof SAID | typeof SAID_OF_BOOKS;
  outcome: Outcome | undefined;
  onAct: (button: Of) => void;
}) {
  const { t } = useTranslation();
  const [asked, setAsked] = useState(false);
  const [asking, setAsking] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const asker = useRef<HTMLButtonElement>(null);
  const word = useRef<HTMLParagraphElement>(null);
  const over = outcome?.over ?? false;
  const said = over ? 'outcome over' : 'outcome';
  const grave = buttons.find(isGrave);

  useEffect(() => {
    // The button that was pressed is gone. Who is already elsewhere is left there.
    const at = document.activeElement;
    if (outcome?.over && outcome.own && (at === document.body || box.current?.contains(at))) {
      word.current?.focus({ preventScroll: true });
    }
  }, [outcome]);

  const ask = () => {
    setAsked(true);
    setAsking(true);
  };
  const keep = () => {
    // It takes the focus only once it can be seen.
    flushSync(() => setAsking(false));
    asker.current?.focus();
  };

  return (
    <div className="decision" ref={box}>
      <div className="row" style={only(!over && !asking)}>
        {buttons.map((button) => {
          const marks = button === 'spoiler' || button === 'unmark';
          const action = t(`moderation.action.${button as Button}`);
          return (
            <button
              // The mark of a spoiler is one button, whichever way it goes: the focus stays on it.
              key={marks ? 'mark' : button}
              ref={isGrave(button) ? asker : undefined}
              type="button"
              className={button === 'approve' || button === 'publish' ? undefined : 'quiet'}
              aria-label={t('moderation.on', { action, name })}
              onClick={() => (isGrave(button) ? ask() : onAct(button))}
            >
              {marks ? (
                <span className="rooms">
                  <span>{action}</span>
                  <Room text={t('moderation.action.spoiler')} />
                  <Room text={t('moderation.action.unmark')} />
                </span>
              ) : (
                action
              )}
            </button>
          );
        })}
      </div>
      {asked && grave && (
        <Question button={grave} now={asking && !over} onKeep={keep} onYes={() => onAct(grave)} />
      )}
      {outcome?.wrong ? (
        <p role="alert" ref={word} tabIndex={-1} className={said}>
          {outcome.text}
        </p>
      ) : (
        // Always here, so that what appears in it is announced.
        <p role="status" ref={word} tabIndex={-1} className={said}>
          {outcome?.text ?? (spoiler ? t('moderation.spoiler') : null)}
        </p>
      )}
      <div className="rooms outcome">
        {sayings.map((key) => (
          <Room key={key} text={t(key)} />
        ))}
      </div>
    </div>
  );
}

/** As large as a text, which is not there: neither seen, nor read, nor found. */
const Room = ({ text }: { text: string }) => <span aria-hidden="true" data-room={text} />;

function Item({
  one,
  buttons,
  outcome,
  titleOf,
  onAct,
}: {
  one: Judged;
  buttons: readonly OpinionButton[];
  outcome: Outcome | undefined;
  titleOf: TitleOf;
  onAct: (one: Judged, button: OpinionButton) => void;
}) {
  const { t, i18n } = useTranslation();
  const time = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });
  const book = titleOf(one.book);
  const name = visible(one.name);
  return (
    <li>
      <p className="who">
        <bdi>{name}</bdi>{' '}
        {one.stars !== undefined && (
          <span className="score">{t('opinions.score', { stars: one.stars })}</span>
        )}{' '}
        <time className="aside" dateTime={one.sent}>
          {time.format(new Date(one.sent))}
        </time>
      </p>
      <ul className="facts aside">
        <li>{t(`moderation.kind.${one.kind}`)}</li>
        <li lang={book?.language}>{book?.title ?? one.book}</li>
        <li>{languageName(one.language)}</li>
      </ul>
      {one.unusual !== undefined && (
        <p className="warning">{t('moderation.unusual', { codes: one.unusual })}</p>
      )}
      {one.likeAuthor && <p className="warning">{t('moderation.likeAuthor')}</p>}
      {one.parent && !one.parent.shown && <p>{t('moderation.answersNothing')}</p>}
      {one.parent && one.parent.text !== '' && (
        <blockquote>
          <p className="aside">
            {t('moderation.answers')} <bdi>{visible(one.parent.name)}</bdi>
          </p>
          <p className="said" dir="auto">
            {visible(one.parent.text)}
          </p>
        </blockquote>
      )}
      <p className="said" lang={one.language} dir="auto">
        {visible(one.text)}
      </p>
      <Decision
        name={name}
        spoiler={one.spoiler}
        buttons={buttons}
        sayings={SAID}
        outcome={outcome}
        onAct={(button) => onAct(one, button)}
      />
    </li>
  );
}

function List({
  title,
  none,
  more,
  list,
  buttonsOf,
  outcomes,
  titleOf,
  onAct,
}: {
  title: string;
  none: string;
  more: string;
  list: ModerationList;
  buttonsOf: (one: Judged) => readonly OpinionButton[];
  outcomes: ReadonlyMap<Key, Outcome>;
  titleOf: TitleOf;
  onAct: (one: Judged, button: OpinionButton) => void;
}) {
  const id = useId();
  return (
    <section>
      <h2 id={id}>{title}</h2>
      {list.items.length === 0 ? (
        <p>{none}</p>
      ) : (
        <ul className="opinions" aria-labelledby={id}>
          {list.items.map((one) => (
            <Item
              key={one.id}
              one={one}
              buttons={buttonsOf(one)}
              outcome={outcomes.get(one.id)}
              titleOf={titleOf}
              onAct={onAct}
            />
          ))}
        </ul>
      )}
      {list.more && <p className="aside">{more}</p>}
    </section>
  );
}

/** What is told of a book by its card, which the server sends: it may be of another version. */
function titleIn({ card }: ManagedBook, language: string) {
  const text = bookText(listingOf(card), language);
  return { title: text(card.titleKey), language: text.language };
}

function BookItem({
  one,
  outcome,
  onAct,
}: {
  one: ManagedBook;
  outcome: Outcome | undefined;
  onAct: (one: ManagedBook, button: BookButton) => void;
}) {
  const { t, i18n } = useTranslation();
  const { title, language } = titleIn(one, i18n.language);
  const { id, state, draft, changed } = one;
  const waits = state === 'waiting';
  const time = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });
  const buttons: BookButton[] = !waits
    ? [draft ? 'withdraw' : 'retire']
    : draft?.ready === false
      ? []
      : ['publish'];
  return (
    <li>
      <p className="who">
        <bdi lang={language}>{title}</bdi>
      </p>
      <ul className="facts aside">
        <li>{t(waits ? 'moderation.books.waiting' : 'moderation.books.public')}</li>
        {changed !== undefined && (
          <li>
            <time dateTime={changed}>
              {t('moderation.books.since', { date: time.format(new Date(changed)) })}
            </time>
          </li>
        )}
        <li>
          <a href={`./#/book/${encodeURIComponent(id)}`}>{t('moderation.books.open')}</a>
        </li>
      </ul>
      {draft?.ready === false && <p className="warning">{t('moderation.books.unready')}</p>}
      {draft && !waits && <p>{t('moderation.books.toStories')}</p>}
      {!draft && waits && <p className="warning">{t('moderation.books.toDrafts')}</p>}
      {(buttons.length > 0 || outcome) && (
        <Decision
          name={title}
          buttons={buttons}
          sayings={SAID_OF_BOOKS}
          outcome={outcome}
          onAct={(button) => onAct(one, button)}
        />
      )}
    </li>
  );
}

function Books({
  books,
  outcomes,
  onAct,
}: {
  books: readonly ManagedBook[];
  outcomes: ReadonlyMap<Key, Outcome>;
  onAct: (one: ManagedBook, button: BookButton) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  // Those to be decided on first. The list is that of when it was asked for: nothing moves in it.
  const inOrder = [
    ...books.filter(({ state }) => state === 'waiting'),
    ...books.filter(({ state }) => state === 'public'),
  ];
  return (
    <section>
      <h2 id={id}>{t('moderation.books.title')}</h2>
      {books.length === 0 ? (
        <p>{t('moderation.books.none')}</p>
      ) : (
        <ul className="opinions" aria-labelledby={id}>
          {inOrder.map((one) => (
            <BookItem key={one.id} one={one} outcome={outcomes.get(one.id)} onAct={onAct} />
          ))}
        </ul>
      )}
    </section>
  );
}

const mark = (one: Judged): OpinionButton => (one.spoiler ? 'unmark' : 'spoiler');
/** A reply to what is not shown would never appear: the server would not publish it. */
const forWaiting = (one: Judged): OpinionButton[] =>
  one.parent?.shown === false ? [mark(one), 'reject'] : ['approve', mark(one), 'reject'];
const forPublished = (one: Judged): OpinionButton[] => [mark(one), 'remove'];

/** The lists with an entry marked as giving the story away, or no longer. */
const marked = ({ waiting, published, books }: Lists, id: number, spoiler: boolean): Lists => {
  const within = (list: ModerationList): ModerationList => ({
    ...list,
    items: list.items.map((one) => (one.id === id ? { ...one, spoiler } : one)),
  });
  return { waiting: within(waiting), published: within(published), books };
};

const ENTRIES = '.opinions > li';

function Page({ service, titleOf: inTheApp, onSession }: Omit<ModerationProps, 'language'>) {
  const { t, i18n } = useTranslation();
  /** Null until it is known whether there is a session. */
  const [open, setOpen] = useState<boolean | null>(null);
  const [lists, setLists] = useState<Lists | null>(null);
  /** `still` when signing out did not work, and the session goes on. */
  const [problem, setProblem] = useState<Problem | 'still' | null>(null);
  const [leaving, setLeaving] = useState(false);
  /** Why the key is asked for again. */
  const [said, setSaid] = useState<string | null>(null);
  /** What became of the entries of these lists, by id. */
  const [outcomes, setOutcomes] = useState(NO_OUTCOMES);
  /**
   * The page is asking for the lists or signing out: what else of the two is pressed meanwhile is not
   * heard. The buttons of the entries still are, as long as they are there.
   */
  const busy = useRef(false);
  /** What is being asked for each entry, by id: one thing at a time. A new map for each session. */
  const underway = useRef(new Map<Key, Promise<void>>());
  const heading = useRef<HTMLHeadingElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const main = useRef<HTMLElement>(null);
  const again = useRef<HTMLButtonElement>(null);
  const moves = useRef<Moves>(null);

  useEffect(() => {
    document.title = t('moderation.title');
  }, [t]);
  useEffect(() => {
    if (said !== null) {
      status.current?.focus();
    }
  }, [said]);

  useEffect(() => {
    const watch = watchMoves(main.current as HTMLElement, ENTRIES);
    moves.current = watch;
    return () => watch.stop();
  }, []);
  useEffect(() => {
    // The button was gone while it was tried again.
    if (problem === 'still' && document.activeElement === document.body) {
      again.current?.focus();
    }
  }, [problem]);
  // What waits is asked for by the app only while there is a session: at every change, here.
  useEffect(() => {
    if (open === false || lists) {
      onSession?.(open !== false);
    }
  }, [open, lists, onSession]);

  /** Lets no press through to an entry which may have been meant for something else. */
  const guard = (event: MouseEvent) => {
    const entry = (event.target as Element).closest(ENTRIES);
    // The keyboard says which button it presses, and has no presses in pairs.
    if (entry === null || event.detail === 0) {
      return;
    }
    if (event.detail > 1 || moves.current?.justMoved(entry)) {
      event.stopPropagation();
    }
  };

  /** Nothing of what was read stays on the page. */
  const close = useCallback((text: string | null) => {
    setOpen(false);
    setLists(null);
    setOutcomes(NO_OUTCOMES);
    setProblem(null);
    setSaid(text);
    underway.current = new Map();
  }, []);

  /** Whether the lists are now those of the server. */
  const bring = useCallback(async (): Promise<Problem | null> => {
    const had = await service.lists();
    if (typeof had === 'string') {
      return had;
    }
    setOpen(true);
    setLists(had);
    return null;
  }, [service]);

  useEffect(() => {
    let current = true;
    void service.lists().then((had) => {
      if (!current) {
        return;
      }
      if (had === 'closed') {
        setOpen(false);
      } else if (typeof had === 'string') {
        setProblem(had);
      } else {
        setOpen(true);
        setLists(had);
      }
    });
    return () => {
      current = false;
    };
  }, [service]);

  /** Runs what asks something of the server, unless something else is being asked. */
  const alone = async (run: () => Promise<void>) => {
    if (busy.current) {
      return;
    }
    busy.current = true;
    setProblem(null);
    setSaid(null);
    await run();
    busy.current = false;
  };

  /** The lists again. The old ones go first: nothing can be aimed at while it is about to change. */
  const refresh = async () => {
    setLists(null);
    // What is being done is waited for, or the new lists might not know of it.
    await Promise.all(underway.current.values());
    setOutcomes(NO_OUTCOMES);
    const why = await bring();
    if (why === 'closed') {
      close(open === null ? null : t('moderation.over'));
    } else {
      setProblem(why);
    }
  };

  /** Asks one thing for an entry, and says in its place what became of it. */
  const ask = (
    key: Key,
    button: Button,
    asking: () => Promise<readonly Key[] | Problem>,
    marks = false,
  ) => {
    const session = underway.current;
    if (session.has(key)) {
      return;
    }
    const tell = (keys: readonly Key[], outcome: Omit<Outcome, 'own'>) =>
      setOutcomes(
        (had) =>
          new Map([...had, ...keys.map((id) => [id, { ...outcome, own: id === key }] as const)]),
      );
    const run = async () => {
      const had = await asking();
      if (session !== underway.current) {
        // The session it was asked in is over, and its lists are gone.
        return;
      }
      session.delete(key);
      if (had === 'closed') {
        close(t('moderation.over'));
      } else if (typeof had === 'string') {
        const over = had === 'unchanged';
        const text = t(`moderation.problem.${over ? had : 'failed'}`);
        tell([key], { text, wrong: true, over });
      } else {
        if (marks) {
          setLists((lists) => lists && marked(lists, key as number, button === 'spoiler'));
        }
        tell(had, { text: t(`moderation.done.${button}`), wrong: false, over: !marks });
      }
    };
    session.set(key, run());
  };
  const act = (one: Judged, button: OpinionButton) =>
    ask(
      one.id,
      button,
      () => service.act(one.id, ASKED[button]),
      ASKED[button].action === 'spoiler',
    );
  const decide = (one: ManagedBook, button: BookButton) =>
    ask(one.id, button, async () => {
      const had = await service.decide(one.id, button === 'publish' ? 'publish' : 'withdraw');
      if (typeof had !== 'string') {
        // The app may be open in another window.
        onSession?.(true);
      }
      return had;
    });

  const leave = () =>
    alone(async () => {
      setLeaving(true);
      const why = await service.signOut();
      setLeaving(false);
      // With no session there is nothing left to end.
      if (why === null || why === 'closed') {
        close(t('moderation.left'));
      } else {
        // Whoever is leaving does not want them there; asked for again, they come back.
        setLists(null);
        setProblem('still');
      }
    });

  /** The drafts are not part of the app: the server names them. */
  const titleOf: TitleOf = (id) => {
    const book = lists?.books.find((one) => one.id === id);
    return inTheApp(id) ?? (book ? titleIn(book, i18n.language) : null);
  };

  /** From a button that goes: the focus is taken to the start of what comes. */
  const retry = () =>
    void alone(async () => {
      await refresh();
      heading.current?.focus();
    });
  const enter = () => {
    setOpen(true);
    retry();
  };

  return (
    <div className="screen moderation">
      <header className="bar">
        <p className="brand">{t('app.name')}</p>
        {open && (
          <div className="row">
            <button type="button" className="quiet" onClick={() => void alone(refresh)}>
              {t('moderation.refresh')}
            </button>
            <button type="button" className="quiet" onClick={() => void leave()}>
              {t('moderation.leave')}
            </button>
          </div>
        )}
      </header>
      <main ref={main} onClickCapture={guard}>
        <h1 ref={heading} tabIndex={-1}>
          {t('moderation.title')}
        </h1>
        {/* Always here, so that what appears in it is announced. */}
        <p role="status" ref={status} tabIndex={-1} className="received">
          {said}
        </p>
        {problem && <p role="alert">{t(`moderation.problem.${problem}`)}</p>}
        {open !== false && lists === null && problem === null && (
          <p>{t(leaving ? 'moderation.leaving' : 'moderation.opening')}</p>
        )}
        {problem !== null && lists === null && open !== false && (
          <button
            type="button"
            ref={again}
            onClick={problem === 'still' ? () => void leave() : retry}
          >
            {t('moderation.retry')}
          </button>
        )}
        {open === false && <SignIn service={service} onOpen={enter} />}
        {lists && (
          <>
            <List
              title={t('moderation.waiting')}
              none={t('moderation.noneWaiting')}
              more={t('moderation.moreWaiting')}
              list={lists.waiting}
              buttonsOf={forWaiting}
              outcomes={outcomes}
              titleOf={titleOf}
              onAct={act}
            />
            <List
              title={t('moderation.published')}
              none={t('moderation.nonePublished')}
              more={t('moderation.morePublished')}
              list={lists.published}
              buttonsOf={forPublished}
              outcomes={outcomes}
              titleOf={titleOf}
              onAct={act}
            />
            <Books books={lists.books} outcomes={outcomes} onAct={decide} />
          </>
        )}
      </main>
    </div>
  );
}

export function Moderation({ language, ...page }: ModerationProps) {
  const [i18n] = useState(() => createModerationI18n(language));

  useEffect(() => {
    const shown = matchLanguage(language, uiLanguages) ?? FALLBACK_LANGUAGE;
    document.documentElement.lang = shown;
    document.documentElement.dir = i18n.dir(shown);
  }, [i18n, language]);

  return (
    <I18nextProvider i18n={i18n}>
      <Page {...page} />
    </I18nextProvider>
  );
}
